// The PWA's service worker, served at the fixed /sw.js. It precaches the build's own files, serves
// the app shell for the PWA's page loads and the app's files from its caches, and deletes older
// builds' caches once its own page loads; /api and other origins go to the network untouched. It shows each push as its chat's notification, opens the chat on a tap, and
// registers a subscription the browser replaced.
import type { TOption } from "@bellaclaw/shared";
import { chatIdOf, chatPath, notificationOf } from "./data/push/PushNotifications";
import { deviceBody, subscriptionOf } from "./data/push/PushSubscriptions";
import { CLIENT_HEADER } from "./data/remote/ApiClient";

// What the worker uses of its scope; TypeScript's DOM library, which the rest of the PWA needs, does
// not declare a worker's
type TExtendableEvent = Event & { waitUntil(promise: Promise<unknown>): void };
type TFetchEvent = TExtendableEvent & {
  request: Request;
  respondWith(response: Promise<Response>): void;
};
type TPushEvent = TExtendableEvent & { data: { text(): string } | null };
type TNotificationClickEvent = TExtendableEvent & { notification: Notification };
type TSubscriptionChangeEvent = TExtendableEvent & {
  oldSubscription: PushSubscription | null;
  newSubscription: PushSubscription | null;
};
type TWindowClient = {
  url: string;
  focus(): Promise<unknown>;
  postMessage(message: unknown): void;
};
// Chrome's renotify, which TypeScript's DOM library leaves out: a notification that replaces its
// chat's alerts again
type TNotificationOptions = NotificationOptions & { renotify: boolean };
type TWorkerScope = {
  addEventListener(type: "install" | "activate", listener: (event: TExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: TFetchEvent) => void): void;
  addEventListener(type: "message", listener: () => void): void;
  addEventListener(type: "push", listener: (event: TPushEvent) => void): void;
  addEventListener(
    type: "notificationclick",
    listener: (event: TNotificationClickEvent) => void,
  ): void;
  addEventListener(
    type: "pushsubscriptionchange",
    listener: (event: TSubscriptionChangeEvent) => void,
  ): void;
  skipWaiting(): Promise<void>;
  registration: ServiceWorkerRegistration;
  location: Location;
  clients: {
    claim(): Promise<void>;
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<TWindowClient[]>;
    openWindow(url: string): Promise<unknown>;
  };
};

declare const self: TWorkerScope;
// the build's files, the page "/" among them, as a JSON list; the gateway's build defines it
declare const PRECACHE_JSON: string;
// differs between builds, so a new build installs a new worker with its own cache
declare const BUILD_VERSION: string;

const PRECACHE: string[] = JSON.parse(PRECACHE_JSON);

const CACHE_PREFIX = "bellaclaw-";
const CACHE = `${CACHE_PREFIX}${BUILD_VERSION}`;
const SHELL = "/";
// the gateway's paths that are not the PWA's
const NOT_PWA = /^\/api(\/|$)/;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

// open pages come under this worker, so they work offline from now on. It deletes no cache: a page
// of the previous build may still be loading and ask for its files
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// a precached answer, this build's first; a file of the previous build, which a page loaded from its
// cache asks for; or the network's when the cache was cleared (sign-out clears it)
async function fromCache(request: Request, path: string): Promise<Response> {
  const cached = (await caches.match(path, { cacheName: CACHE })) ?? (await caches.match(path));

  if (cached !== undefined) {
    return cached;
  }

  return fetch(request);
}

// the app's other caches, once this build's page is loading and no newer worker is installing or
// waiting with its own cache
async function prune() {
  const names = await caches.keys();

  if (self.registration.installing !== null || self.registration.waiting !== null) {
    return;
  }

  for (const name of names) {
    if (name.startsWith(CACHE_PREFIX) && name !== CACHE) {
      await caches.delete(name);
    }
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (url.origin !== self.location.origin || NOT_PWA.test(url.pathname)) {
    return;
  }

  // A page load gets this build's page, which no longer needs an older build's files, or the
  // network's. Other files come from any of the app's caches: a page of the previous build, which
  // came under this worker as it activated, asks for its own
  if (request.mode === "navigate") {
    const page = caches.match(SHELL, { cacheName: CACHE });
    event.respondWith(page.then((cached) => cached ?? fetch(request)));
    event.waitUntil(
      page.then(async (cached) => {
        if (cached !== undefined) {
          await prune();
        }
      }),
    );
  } else {
    event.respondWith(fromCache(request, url.pathname));
  }
});

// the page's Reload on "A new version is ready"
self.addEventListener("message", () => {
  self.skipWaiting();
});

// NOTE: every push shows a notification, even one that does not parse, all inside waitUntil:
// Safari takes the permission from a site whose push shows nothing. The server sends none while a
// page of the account has its live stream open. One notification per chat: its tag is the chat id, so a later
// push replaces it; the chat's shown ones are closed first, as WebKit does not always replace by
// tag
self.addEventListener("push", (event) => {
  const show = async () => {
    const notification = notificationOf(() => event.data?.text());
    const chatId = notification.chatId;
    const options: TNotificationOptions = {
      body: notification.text,
      tag: chatId ?? "",
      data: { chatId },
      icon: "/icons/icon-192.png",
      renotify: chatId !== undefined,
    };

    // NOTE: an empty tag would match every notification
    if (chatId !== undefined) {
      try {
        for (const shown of await self.registration.getNotifications({ tag: chatId })) {
          shown.close();
        }
      } catch {
        // the new one shows anyway
      }
    }

    await self.registration.showNotification(notification.title, options);
  };
  event.waitUntil(show());
});

// An open page of the app shows the chat and comes to the front; without one, a page opens at the
// chat. Only this origin's own page, never an address from a push
async function openChat(chatId: TOption<string>) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const page = windows.find((window) => !NOT_PWA.test(new URL(window.url).pathname));

  if (page === undefined) {
    await self.clients.openWindow(chatPath(chatId));
    return;
  }

  if (chatId !== undefined) {
    page.postMessage({ openChat: chatId });
  }

  await page.focus();
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openChat(chatIdOf(event.notification.data)));
});

// The browser replaced the subscription: the new one, or one made again with the old one's key,
// registers in the page's session, as the page would
async function registerReplaced(event: TSubscriptionChangeEvent) {
  let subscription = event.newSubscription;
  const applicationServerKey = event.oldSubscription?.options.applicationServerKey;

  if (
    subscription === null &&
    applicationServerKey !== undefined &&
    applicationServerKey !== null
  ) {
    subscription = await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  if (subscription === null) {
    return;
  }

  const replaced = subscriptionOf(subscription);

  if (replaced === undefined) {
    return;
  }

  await fetch("/api/device", {
    method: "PUT",
    headers: { "Content-Type": "application/json", [CLIENT_HEADER]: "pwa" },
    body: JSON.stringify(deviceBody(replaced)),
    credentials: "same-origin",
    redirect: "manual",
  });
}

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(registerReplaced(event));
});
