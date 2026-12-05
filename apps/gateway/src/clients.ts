// The gateway's single-page client, the PWA at /, bundled in memory. Bundled asset names carry a
// content hash, so those are cached for good; the page, the service worker and the icons keep their
// names and are checked again on every load.
import { readdirSync } from "node:fs";
import { join } from "node:path";

// a client's file: its body, and whether its name changes with its content
export type TClientFile = { body: Blob; immutable: boolean };
// a client's files by URL path
export type TClientBuild = Map<string, TClientFile>;

const PWA_ROOT = join(import.meta.dir, "pwa");
const IMMUTABLE = "public, max-age=31536000, immutable";

export const PWA_PAGE = "/index.html";
// the service worker's fixed address, which a new build keeps
export const SW_PATH = "/sw.js";
// a path whose last segment has an extension
const FILE_PATH = /\.[^/]*$/;

// entry's bundle; every URL starts with publicPath
async function bundle(entry: string, publicPath: string): Promise<TClientBuild> {
  const build = await Bun.build({
    entrypoints: [entry],
    minify: true,
    splitting: true,
    publicPath,
    // the PWA's fonts, served beside the bundle: Bun inlines a font the CSS bundles as a data: URL,
    // which the PWA's CSP refuses
    external: ["/fonts/*"],
  });
  const files: TClientBuild = new Map();

  // an output path is relative: ./index.html
  for (const output of build.outputs) {
    files.set(`${publicPath}${output.path.slice(2)}`, {
      body: output,
      immutable: output.path !== "./index.html",
    });
  }

  return files;
}

// The PWA's page and assets, its icons at the fixed /icons/ paths the manifest names, its fonts at
// /fonts/, and its service worker, which precaches all of them and the page at /
export async function buildPwa(): Promise<TClientBuild> {
  const files = await bundle(join(PWA_ROOT, "index.html"), "/");

  for (const folder of ["icons", "fonts"]) {
    for (const name of readdirSync(join(PWA_ROOT, folder))) {
      if (!name.endsWith(".css")) {
        files.set(`/${folder}/${name}`, {
          body: Bun.file(join(PWA_ROOT, folder, name)),
          immutable: false,
        });
      }
    }
  }

  const precache = ["/"];
  const hasher = new Bun.CryptoHasher("sha256");

  for (const [path, file] of files) {
    if (path !== PWA_PAGE) {
      precache.push(path);
    }

    hasher.update(path);
    hasher.update(await file.body.arrayBuffer());
  }

  const worker = await Bun.build({
    entrypoints: [join(PWA_ROOT, "sw.ts")],
    minify: true,
    define: {
      PRECACHE_JSON: JSON.stringify(JSON.stringify(precache)),
      BUILD_VERSION: JSON.stringify(hasher.digest("hex").slice(0, 16)),
    },
  });

  for (const output of worker.outputs) {
    files.set(SW_PATH, { body: output, immutable: false });
  }

  return files;
}

// Answers a client's paths: a file of its build, or its page for every other path, so the client
// routes them. `bun run dev` bundles again for every page load, so a refresh shows client edits
export async function createClientServer(build: () => Promise<TClientBuild>, page: string) {
  let files = await build();

  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;

    // a page the worker serves from its cache asks only for the worker
    if (Bun.env.NODE_ENV === "development" && path === SW_PATH) {
      files = await build();
    }

    const file = files.get(path);

    if (file !== undefined && path !== page) {
      let cacheControl = "no-cache";

      if (file.immutable) {
        cacheControl = IMMUTABLE;
      }

      return new Response(file.body, { headers: { "Cache-Control": cacheControl } });
    }

    // a missing file, such as an old build's chunk, is missing: the page in its place breaks the page
    // that asked for it. Deep links have no extension
    if (path !== page && FILE_PATH.test(path)) {
      return new Response(null, { status: 404 });
    }

    if (Bun.env.NODE_ENV === "development") {
      files = await build();
    }

    return new Response(files.get(page)?.body, { headers: { "Cache-Control": "no-cache" } });
  };
}
