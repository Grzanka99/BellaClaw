import { beforeAll, expect, test } from "bun:test";
import { buildPwa, createClientServer, PWA_PAGE, SW_PATH, type TClientBuild } from "./clients";
import { createTestApp } from "./test-utils";

const PWA_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types bellaclaw-sw";
const IMMUTABLE = "public, max-age=31536000, immutable";

let pwa: TClientBuild;
let servePwa: (request: Request) => Promise<Response>;

beforeAll(async () => {
  pwa = await buildPwa();
  servePwa = await createClientServer(async () => pwa, PWA_PAGE);
});

// the build's path whose name matches pattern
function pathOf(pattern: RegExp): string {
  const path = [...pwa.keys()].find((candidate) => pattern.test(candidate));
  expect(path).toBeDefined();

  return path ?? "";
}

test("the API is the API; every other path is the PWA", async () => {
  const { app } = createTestApp();
  const answers: Record<string, string> = {};

  for (const path of ["/", "/app?token=t", "/settings", "/sw.js", "/api/nothing"]) {
    answers[path] = await (await app.request(path)).text();
  }

  expect(answers).toEqual({
    "/": "pwa",
    "/app?token=t": "pwa",
    "/settings": "pwa",
    "/sw.js": "pwa",
    "/api/nothing": '{"error":"Not found"}',
  });
});

test("a missing file is 404; a deep link is the page", async () => {
  const { app } = createTestApp(":memory:", undefined, 60_000, 60_000, { servePwa });
  const page = await pwa.get(PWA_PAGE)?.body.text();

  for (const path of ["/chunk-missing.js", "/chunk-missing.css", "/icons/missing.png"]) {
    expect((await app.request(path)).status, path).toBe(404);
  }

  for (const path of ["/", "/app?token=t", "/?chat=c", "/settings"]) {
    const response = await app.request(path);
    expect(response.status, path).toBe(200);
    expect(await response.text(), path).toBe(page ?? "");
  }
});

test("every PWA answer carries its CSP, and no API answer does", async () => {
  const { app } = createTestApp(":memory:", undefined, 60_000, 60_000, { servePwa });
  const paths = [
    "/",
    "/app?token=t",
    SW_PATH,
    pathOf(/^\/manifest-.*\.webmanifest$/),
    pathOf(/^\/chunk-.*\.js$/),
    pathOf(/^\/chunk-.*\.css$/),
    "/icons/icon-192.png",
    "/fonts/RobotoFlex-latin.woff2",
  ];

  for (const path of paths) {
    const response = await app.request(path);
    expect(response.status, path).toBe(200);
    expect(response.headers.get("Content-Security-Policy"), path).toBe(PWA_CSP);
  }

  expect((await app.request("/api/me")).headers.get("Content-Security-Policy")).not.toBe(PWA_CSP);
});

test("the page and the service worker are checked again on every load; hashed assets are cached for good", async () => {
  const { app } = createTestApp(":memory:", undefined, 60_000, 60_000, { servePwa });
  const page = await app.request("/");
  const worker = await app.request(SW_PATH);
  const script = await app.request(pathOf(/^\/chunk-.*\.js$/));
  const icon = await app.request("/icons/icon-512.png");

  expect(page.headers.get("Cache-Control")).toBe("no-cache");
  expect(page.headers.get("Content-Type")).toStartWith("text/html");
  expect(worker.headers.get("Cache-Control")).toBe("no-cache");
  expect(worker.headers.get("Content-Type")).toStartWith("text/javascript");
  expect(script.headers.get("Cache-Control")).toBe(IMMUTABLE);
  expect(icon.headers.get("Cache-Control")).toBe("no-cache");
});

test("the service worker precaches the page and every file of the build, and the CSS loads fonts from the origin", async () => {
  const worker = await pwa.get(SW_PATH)?.body.text();
  const css = await pwa.get(pathOf(/^\/chunk-.*\.css$/))?.body.text();

  for (const path of pwa.keys()) {
    if (path !== PWA_PAGE && path !== SW_PATH) {
      expect(worker).toContain(`"${path}"`);
    }
  }

  expect(worker).toContain('"/"');
  expect(css).toContain("url(/fonts/RobotoFlex-latin.woff2)");
  expect(css).not.toContain("data:");
});
