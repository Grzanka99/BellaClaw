// The PWA's service worker, served at the fixed /sw.js. It precaches the build's own files and serves
// the app shell for the PWA's page loads. Everything else goes to the network untouched: the API, the
// dashboard and its links are never cached.

// What the worker uses of its scope; TypeScript's DOM library, which the rest of the PWA needs, does
// not declare a worker's
type TExtendableEvent = Event & { waitUntil(promise: Promise<unknown>): void };
type TFetchEvent = TExtendableEvent & {
  request: Request;
  respondWith(response: Promise<Response>): void;
};
type TWorkerScope = {
  addEventListener(type: "install" | "activate", listener: (event: TExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: TFetchEvent) => void): void;
  addEventListener(type: "message", listener: () => void): void;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
};

declare const self: TWorkerScope;
// the build's files, the page "/" among them, as a JSON list; the gateway's build defines it
declare const PRECACHE_JSON: string;
// differs between builds, so a new build installs a new worker with its own cache
declare const BUILD_VERSION: string;

const PRECACHE: string[] = JSON.parse(PRECACHE_JSON);
const PATHS = new Set(PRECACHE);

const CACHE_PREFIX = "bellaclaw-";
const CACHE = `${CACHE_PREFIX}${BUILD_VERSION}`;
const SHELL = "/";
// the gateway's paths that are not the PWA's
const NOT_PWA = /^\/(api|dashboard|link)(\/|$)/;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...PATHS])));
});

// the old builds' caches go; open pages come under this worker, so they work offline from now on
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(CACHE_PREFIX) && name !== CACHE) {
          await caches.delete(name);
        }
      }

      await self.clients.claim();
    })(),
  );
});

// a precached answer, or the network's when the cache was cleared (sign-out clears it)
async function fromCache(request: Request, path: string): Promise<Response> {
  const cached = await caches.match(path, { cacheName: CACHE });

  if (cached !== undefined) {
    return cached;
  }

  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (NOT_PWA.test(url.pathname)) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(fromCache(request, SHELL));
  } else if (PATHS.has(url.pathname)) {
    event.respondWith(fromCache(request, url.pathname));
  }
});

// the page's Reload on "A new version is ready"
self.addEventListener("message", () => {
  self.skipWaiting();
});

export {};
