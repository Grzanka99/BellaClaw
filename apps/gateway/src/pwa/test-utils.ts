// The PWA's data layer against the real gateway, for tests: requests go through the gateway's app
// as the PWA's page would send them from its own origin, with the browser's cookie jar.
import { expect } from "bun:test";
import type { TOption } from "@bellaclaw/shared";
import type { TChatReader } from "../chat-reader";
import { createTestApp, ORIGIN, PASSWORD } from "../test-utils";
import { AccountRepository } from "./data/AccountRepository";
import { ChatRepository } from "./data/ChatRepository";
import { ListsRepository } from "./data/ListsRepository";
import { SessionStore } from "./data/local/SessionStore";
import { ThemeStore } from "./data/local/ThemeStore";
import { ApiClient, type TFetch } from "./data/remote/ApiClient";
import { SettingsRepository } from "./data/SettingsRepository";
import { MutableState, type TState } from "./data/State";

export { ORIGIN, PASSWORD };

// a request as the gateway received it; body: its JSON
export type TSentRequest = { method: string; path: string; headers: Headers; body: unknown };

// localStorage in memory
export class MemoryStorage implements Storage {
  #items = new Map<string, string>();

  get length() {
    return this.#items.size;
  }

  clear() {
    this.#items.clear();
  }

  getItem(key: string) {
    return this.#items.get(key) ?? null;
  }

  key(index: number) {
    return [...this.#items.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.#items.delete(key);
  }

  setItem(key: string, value: string) {
    this.#items.set(key, value);
  }
}

// The gateway's test app and a browser on its origin. offline: requests fail as without a
// connection; failing: paths whose next request answers 503, once each; requests: every request
// sent, oldest first; storage: the browser's localStorage; cleared: how many times the app
// cleared its site data; beforeFetch: awaited with each request's path before it is answered.
// reader: the assistant's database
export function createPwaTest(reader?: TChatReader) {
  const gateway = createTestApp(":memory:", reader);
  const cookies = new Map<string, string>();
  const requests: TSentRequest[] = [];
  const failing: string[] = [];
  const browser: {
    offline: boolean;
    cleared: number;
    failing: string[];
    beforeFetch: TOption<(path: string) => Promise<void>>;
  } = { offline: false, cleared: 0, failing, beforeFetch: undefined };
  const storage = new MemoryStorage();

  const fetcher: TFetch = async (path, init) => {
    await browser.beforeFetch?.(path);

    if (browser.offline) {
      throw new TypeError("Failed to fetch");
    }

    const failure = browser.failing.indexOf(path);

    if (failure !== -1) {
      browser.failing.splice(failure, 1);
      return Response.json({ error: "Unavailable" }, { status: 503 });
    }

    const headers = new Headers(init.headers);
    headers.set("Sec-Fetch-Site", "same-origin");

    if (init.method !== "GET") {
      headers.set("Origin", ORIGIN);
    }

    if (cookies.size > 0) {
      headers.set("Cookie", [...cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    }

    let body: unknown;

    if (typeof init.body === "string") {
      body = JSON.parse(init.body);
    }

    requests.push({ method: init.method ?? "GET", path, headers, body });
    const response = await gateway.app.request(path, { ...init, headers });

    for (const cookie of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = cookie.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);

      if (value === "" || attributes.some((attribute) => attribute.trim() === "Max-Age=0")) {
        cookies.delete(name);
      } else {
        cookies.set(name, value);
      }
    }

    return response;
  };

  // The app's objects as main.tsx wires them; another call is the page loaded again. The page
  // starts hidden, so no stream opens until foreground is set; now: the lists' clock, epoch ms;
  // retryMs: the chats' first retry
  function start(options: { now?: number; retryMs?: number } = {}) {
    const sessionStore = new SessionStore();
    const api = new ApiClient(sessionStore, fetcher);
    const accounts = new AccountRepository({
      api,
      sessionStore,
      origin: ORIGIN,
      clearSiteData: async () => {
        storage.clear();
        browser.cleared += 1;
      },
      sleep: () => Bun.sleep(1),
    });
    const settings = new SettingsRepository(new ThemeStore(storage));
    const foreground = new MutableState(false);
    const now = new MutableState(options.now ?? Date.now());
    const lists = new ListsRepository(api, sessionStore, now);
    const chats = new ChatRepository({
      api,
      sessionStore,
      foreground,
      onListsChanged: () => lists.refresh(),
      retryMs: options.retryMs ?? 1,
    });

    return { sessionStore, api, accounts, settings, chats, lists, foreground, now };
  }

  // a login link of chatKey, as `!app` makes it
  function appLink(chatKey: string) {
    return gateway.token(chatKey);
  }

  // the pasted code of a login link of chatKey on server
  function code(chatKey: string, server = ORIGIN) {
    return `bellaclaw://login?server=${encodeURIComponent(server)}&token=${encodeURIComponent(gateway.token(chatKey))}`;
  }

  return { gateway, browser, cookies, requests, storage, start, appLink, code };
}

// resolves once state holds what check wants; a few seconds at most
export async function waitFor<T>(state: TState<T>, check: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 2_000 && !check(state.value); attempt++) {
    await Bun.sleep(1);
  }

  expect(check(state.value)).toBe(true);

  return state.value;
}

// the last request sent to path
export function lastRequest(requests: TSentRequest[], path: string): TOption<TSentRequest> {
  return requests.findLast((request) => request.path === path);
}
