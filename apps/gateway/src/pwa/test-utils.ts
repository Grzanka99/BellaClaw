// The PWA's data layer against the real gateway, for tests: requests go through the gateway's app
// as the PWA's page would send them from its own origin, with the browser's cookie jar.
import { expect } from "bun:test";
import type {
  TCommandState,
  TGatewayModelState,
  TGatewayModelUpdate,
  TGatewayServer,
  TGatewayServiceTier,
  TOption,
} from "@bellaclaw/shared";
import type { TChatReader } from "../chat-reader";
import type { TInternalApiResult } from "../internal-api";
import { createTestApp, deviceKeys, ORIGIN, PASSWORD, registerApp } from "../test-utils";
import { AccountRepository } from "./data/AccountRepository";
import { ChatRepository } from "./data/ChatRepository";
import { FactsRepository } from "./data/FactsRepository";
import { ListsRepository } from "./data/ListsRepository";
import { ChatStore } from "./data/local/ChatStore";
import { SessionStore } from "./data/local/SessionStore";
import { ThemeStore } from "./data/local/ThemeStore";
import { PushRepository } from "./data/push/PushRepository";
import type { TPushSubscriptions, TSubscribeResult } from "./data/push/PushSubscriptions";
import { RemindersRepository } from "./data/RemindersRepository";
import { ResearchRepository } from "./data/ResearchRepository";
import { ApiClient, type TFetch } from "./data/remote/ApiClient";
import { ServerRepository } from "./data/ServerRepository";
import { SettingsRepository } from "./data/SettingsRepository";
import { MutableState, type TState } from "./data/State";
import { EPushStep, type TPushSubscription } from "./model/Push";

export { ORIGIN, PASSWORD };

// The browser's Push API in memory. permissionState: the site's permission, undefined for a browser
// without push; promptAnswer: what the prompt turns a "default" into; subscription: the current
// one, each new one with the next endpoint on host; refusal: the browser's error when its push
// service refuses to subscribe; isStalled: subscribing never answers, as when the push service is
// down; closed: the chat ids whose notifications were closed, "*" for all
export class FakePushSubscriptions implements TPushSubscriptions {
  permissionState: TOption<NotificationPermission> = "default";
  promptAnswer: NotificationPermission = "granted";
  subscription: TOption<TPushSubscription>;
  host = "fcm.googleapis.com";
  refusal: TOption<string>;
  isStalled = false;
  closed: string[] = [];
  #count = 0;

  permission() {
    return this.permissionState;
  }

  async requestPermission() {
    if (this.permissionState === "default") {
      this.permissionState = this.promptAnswer;
    }

    return this.permissionState ?? "denied";
  }

  async current() {
    return this.subscription;
  }

  async subscribe(vapidPublicKey: string): Promise<TSubscribeResult> {
    if (this.refusal !== undefined) {
      return { kind: "failed", error: { step: EPushStep.Subscribe, message: this.refusal } };
    }

    if (this.isStalled) {
      return new Promise<TSubscribeResult>(() => {});
    }

    this.#count += 1;
    const { publicKey, authSecret } = deviceKeys(0);
    this.subscription = {
      endpoint: `https://${this.host}/fcm/send/browser-${this.#count}`,
      publicKey,
      authSecret,
      applicationServerKey: vapidPublicKey,
    };

    return { kind: "subscribed", subscription: this.subscription };
  }

  async unsubscribe() {
    this.subscription = undefined;
  }

  async closeNotifications(chatIds?: string[]) {
    this.closed.push(...(chatIds ?? ["*"]));
  }
}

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

// GET /api/model as the Android app's tests answer it: opencode-go, Utility on GLM 5 at low, the
// other roles on Kimi K3.1 Pro at the model's default; Kimi takes a service tier, GLM 5 none
export function modelAnswer(
  mainModel = "kimi-k3.1-pro",
  mainServiceTier: TGatewayServiceTier = "default",
): TGatewayModelState {
  const purpose = (name: string, model: string) => ({
    purpose: name,
    model,
    effort: "default" as const,
    serviceTier: "default" as const,
  });

  return {
    provider: "opencode-go",
    providers: ["opencode-go", "openai-codex"],
    purposes: [
      { ...purpose("Utility", "glm-5"), effort: "low" },
      { ...purpose("Main", mainModel), serviceTier: mainServiceTier },
      purpose("Specialist", "kimi-k3.1-pro"),
      purpose("SpecialistAccurate", "kimi-k3.1-pro"),
      purpose("ScheduledTask", "kimi-k3.1-pro"),
    ],
    availableModels: [
      {
        id: "kimi-k3.1-pro",
        name: "Kimi K3.1 Pro",
        supportedEfforts: ["low", "medium", "high"],
        supportsServiceTier: true,
      },
      { id: "glm-5", name: "GLM 5", supportedEfforts: ["low", "high"], supportsServiceTier: false },
    ],
  };
}

// GET /api/server as the Android app's tests answer it: on commit abc1234, the run's latest step
// text in state
export function serverAnswer(text: string, state: TCommandState): TGatewayServer {
  return {
    canUpdate: true,
    commit: "abc1234",
    update: { runId: "run-1", text, state, outcome: state, updatedAt: 1 },
  };
}

// The gateway's test app and a browser on its origin. offline: requests fail as without a
// connection; failing: paths whose next request answers 503, once each; requests: every request
// sent, oldest first; storage: the browser's localStorage; cleared: how many times the app
// cleared its site data, and reloads: how many times it then loaded the page again; beforeFetch: awaited with each request's path and init before it is answered. push: the browser's Push API.
// reader: the assistant's database. models: the assistant's answers to GET (model) and PUT
// /api/model (update), modelAnswer() until a test sets another, and every PUT body, oldest first
export function createPwaTest(reader?: TChatReader) {
  const gateway = createTestApp(":memory:", reader);
  const models: {
    model: TInternalApiResult<TGatewayModelState>;
    update: TInternalApiResult<TGatewayModelState>;
    updates: TGatewayModelUpdate[];
  } = { model: { data: modelAnswer() }, update: { data: modelAnswer() }, updates: [] };
  gateway.assistant.internalApi.getModel = async () => models.model;
  gateway.assistant.internalApi.updateModel = async (_accountId, update) => {
    models.updates.push(update);

    return models.update;
  };
  const cookies = new Map<string, string>();
  const requests: TSentRequest[] = [];
  const failing: string[] = [];
  const browser: {
    offline: boolean;
    cleared: number;
    reloads: number;
    failing: string[];
    beforeFetch: TOption<(path: string, init: RequestInit) => Promise<void>>;
  } = { offline: false, cleared: 0, reloads: 0, failing, beforeFetch: undefined };
  const storage = new MemoryStorage();
  const push = new FakePushSubscriptions();

  const fetcher: TFetch = async (path, init) => {
    await browser.beforeFetch?.(path, init);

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
  // retryMs: the chats' first retry; requestTimeoutMs: how long an ordinary request may take
  function start(options: { now?: number; retryMs?: number; requestTimeoutMs?: number } = {}) {
    const sessionStore = new SessionStore();
    const api = new ApiClient(sessionStore, fetcher, options.requestTimeoutMs);
    const accounts = new AccountRepository({
      api,
      sessionStore,
      origin: ORIGIN,
      clearSiteData: async (shouldReload) => {
        storage.clear();
        browser.cleared += 1;

        if (shouldReload) {
          browser.reloads += 1;
        }
      },
      sleep: () => Bun.sleep(1),
    });
    const settings = new SettingsRepository(api, sessionStore, new ThemeStore(storage));
    const foreground = new MutableState(false);
    const now = new MutableState(options.now ?? Date.now());
    const lists = new ListsRepository(api, sessionStore, now);
    const server = new ServerRepository(api, sessionStore);
    const reminders = new RemindersRepository(api, sessionStore);
    const facts = new FactsRepository(api);
    const chats = new ChatRepository({
      api,
      sessionStore,
      settings: settings.settings,
      foreground,
      onListsChanged: () => lists.refresh(),
      onResearchChanged: (key) => research.refresh(key),
      onResearchChatChanged: (key) => research.refreshMissingAnswer(key),
      onServerChanged: () => server.refresh(),
      onRemindersChanged: () => reminders.refresh(),
      retryMs: options.retryMs ?? 1,
    });
    const research = new ResearchRepository(
      api,
      sessionStore,
      new ChatStore(storage),
      chats.researchKeys,
    );
    const pushRepository = new PushRepository({
      api,
      session: sessionStore.session,
      subscriptions: push,
      isHomeScreenMissing: false,
      foreground,
      openChats: chats.openChats,
    });

    return {
      sessionStore,
      api,
      accounts,
      settings,
      chats,
      lists,
      research,
      reminders,
      facts,
      server,
      foreground,
      now,
      push: pushRepository,
    };
  }

  // a login link of chatKey, as `!app` makes it
  function appLink(chatKey: string) {
    return gateway.token(chatKey);
  }

  // the pasted code of a login link of chatKey on server
  function code(chatKey: string, server = ORIGIN) {
    return `bellaclaw://login?server=${encodeURIComponent(server)}&token=${encodeURIComponent(gateway.token(chatKey))}`;
  }

  // the app started, signed in as ada
  async function startSignedIn() {
    await registerApp(gateway.sendApp, gateway.store, "ada");
    const app = start();
    await app.accounts.signIn("ada", PASSWORD);

    return app;
  }

  return {
    gateway,
    browser,
    push,
    cookies,
    requests,
    storage,
    models,
    start,
    startSignedIn,
    appLink,
    code,
  };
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
