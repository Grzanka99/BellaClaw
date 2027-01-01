import { afterEach, describe, expect, test } from "bun:test";
import {
  appMediaTable,
  cronEngineJobsTable,
  ECronJobStatus,
  ECronJobType,
  EResearchState,
  listItemsTable,
  listsTable,
  memoriesTable,
  researchRunsTable,
} from "@bellaclaw/database";
import type {
  TGatewayAppMessage,
  TGatewayModelCatalog,
  TGatewayStreamEvent,
  TOption,
} from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import type { TInternalApiResult } from "../../../internal-api";
import { createAssistantDatabase, registerApp, waitUntil } from "../../../test-utils";
import type { TChatLookup } from "../../data/ChatRepository";
import type { TState } from "../../data/State";
import { BELLACLAW_CHAT_ID, EBotIcon, newChatId } from "../../model/Chat";
import {
  EAuthor,
  ECommandState,
  ECommandTone,
  EImageRefusal,
  ESendState,
} from "../../model/Message";
import { EEffort, type TChatProvider, type TModelChoice } from "../../model/Models";
import { createPwaTest, modelAnswer, PASSWORD } from "../../test-utils";
import { HomeState } from "../home/HomeState";
import { chatRows, pendingSendKey, type TActivityRow } from "./ChatRows";
import { ChatState, type TChatUiState } from "./ChatState";
import type { TModelPickerState } from "./ModelPicker";

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

// the first value of state that holds, within a few seconds
async function until<T>(state: TState<T>, holds: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 3_000; attempt++) {
    if (holds(state.value)) {
      return state.value;
    }

    await Bun.sleep(1);
  }

  expect(holds(state.value)).toBe(true);

  return state.value;
}

function messages(state: TChatUiState) {
  return state.rows.flatMap((row) => {
    if (row.kind === "item") {
      return [row.message];
    }

    return [];
  });
}

function cards(state: TChatUiState) {
  return state.rows.filter((row) => row.kind === "command");
}

function liveCard(state: TChatUiState) {
  const first = state.rows[0];

  if (first?.kind === "activity" && first.isLive) {
    return first;
  }

  return undefined;
}

// the picker's providers once its list is loaded; none before
function loaded(picker: TModelPickerState | undefined): TChatProvider[] {
  if (picker?.providers.kind === "loaded") {
    return picker.providers.value;
  }

  return [];
}

// opens chat's model picker and waits for its list
async function openedPicker(chat: ChatState): Promise<TModelPickerState> {
  chat.openModelPicker();
  const ui = await until(
    chat.uiState,
    (state) => state.isPickerOpen && loaded(state.picker).length > 0,
  );

  return ui.picker as TModelPickerState;
}

// the model of a plain chat found
function modelOf(lookup: TChatLookup): TModelChoice | undefined {
  if (lookup.kind === "found" && lookup.chat.kind === "plain") {
    return lookup.chat.model;
  }

  return undefined;
}

// GET /api/models as the Android app's tests answer it: opencode-go's Kimi and GLM 5, and Codex's
// GPT 5.5, usable when isCodexUsable
function catalog(isCodexUsable = false): TGatewayModelCatalog {
  let reason: string | undefined = "The OpenAI Codex login is not connected";

  if (isCodexUsable) {
    reason = undefined;
  }

  return {
    providers: [
      {
        id: "opencode-go",
        usable: true,
        models: [
          {
            id: "kimi-k3.1-pro",
            name: "Kimi K3.1 Pro",
            supportedEfforts: ["low", "medium", "high"],
          },
          { id: "glm-5", name: "GLM 5", supportedEfforts: ["low", "high"] },
        ],
      },
      {
        id: "openai-codex",
        usable: isCodexUsable,
        reason,
        models: [
          { id: "gpt-5.5", name: "GPT 5.5", supportedEfforts: ["low", "medium", "high", "xhigh"] },
        ],
      },
    ],
  };
}

const PHOTO = new Uint8Array([1, 2, 3]);

// how long an ordinary request may take on a page loadedWithTimeout opens
const REQUEST_TIMEOUT_MS = 200;

// the next method request to path never answers, as on a network that changed under it; it fails
// once its signal aborts, as fetch does
function hang(pwa: ReturnType<typeof createPwaTest>, method: string, path: string) {
  pwa.browser.beforeFetch = (requested, init) => {
    if (requested !== path || init.method !== method) {
      return Promise.resolve();
    }

    pwa.browser.beforeFetch = undefined;

    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    });
  };
}

// the page loaded again, visible, with ordinary requests given up after REQUEST_TIMEOUT_MS, and
// chatId's screen open on it
async function loadedWithTimeout(pwa: ReturnType<typeof createPwaTest>, chatId: string) {
  const app = pwa.start({ retryMs: 1, requestTimeoutMs: REQUEST_TIMEOUT_MS });
  await app.accounts.restore();
  app.foreground.value = true;
  cleanups.push(() => {
    app.foreground.value = false;
  });
  const chat = new ChatState({
    chats: app.chats,
    lists: app.lists,
    research: app.research,
    reminders: app.reminders,
    settings: app.settings,
    chatId,
  });
  cleanups.push(chat.open());

  return chat;
}

// The PWA signed in as ada, the page visible, with the gateway following the assistant's stream;
// retryMs: the first retry of a failed read
// isCodexUsable: the model list's Codex can be used
async function signedIn(
  options: { foreground?: boolean; retryMs?: number; isCodexUsable?: boolean } = {},
) {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
  // the assistant's answer to GET /api/models, catalog() until a test sets another
  const chatModels = {
    answer: { data: catalog(options.isCodexUsable) } as TInternalApiResult<TGatewayModelCatalog>,
  };
  pwa.gateway.assistant.internalApi.getModels = async () => chatModels.answer;
  const ada = await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
  cleanups.push(await pwa.gateway.startFollowing());
  const app = pwa.start({ now: 1_000, retryMs: options.retryMs });
  cleanups.push(() => {
    app.foreground.value = false;
  });
  await app.accounts.signIn("ada", PASSWORD);
  app.foreground.value = options.foreground ?? true;
  const accountId = ada.publicId ?? "";
  const owner = `account:${accountId}`;
  const bella = `bella:${accountId}`;
  let revision = 0;

  // a row of chatId as the assistant stores it, with the JSON columns given
  async function addRow(
    chatId: string,
    author: "user" | "assistant",
    text: string,
    columns: {
      steps?: unknown;
      command?: unknown;
      listFinished?: unknown;
      reminderDone?: unknown;
      attachments?: unknown;
      clientMessageId?: string;
    } = {},
  ) {
    const { clientMessageId, ...json } = columns;
    const row = await database.insertRow(chatId, author, "message", text, clientMessageId);
    const set: Record<string, string> = {};

    for (const [column, value] of Object.entries(json)) {
      set[column] = JSON.stringify(value);
    }

    if (Object.keys(set).length > 0) {
      await database.db.update(memoriesTable).set(set).where(eq(memoriesTable.id, row.id));
    }

    return row.id;
  }

  // the assistant's event of ada's account
  function push(event: Record<string, unknown>) {
    pwa.gateway.assistant.push({ accountId, ...event } as TGatewayStreamEvent);
  }

  // key's transcript changed, bella's by default; rewrite: rows were removed or replaced
  async function changed(rewrite = false, key = bella) {
    revision += 1;
    let rewriteRevision = 0;

    if (rewrite) {
      rewriteRevision = revision;
    }

    await database.setRevision(key, owner, revision, rewriteRevision);
    push({ type: "changed", conversationKey: key, revision, rewriteRevision });
  }

  // the count-th message the assistant was sent, once it arrives
  async function sent(count: number): Promise<TGatewayAppMessage> {
    const sends = pwa.gateway.assistant.sends;

    for (let attempt = 0; attempt < 3_000 && sends.length < count; attempt++) {
      await Bun.sleep(1);
    }

    const send = sends[count - 1];

    if (send === undefined) {
      throw new Error("no send arrived");
    }

    return send.message;
  }

  // a plain chat of ada's account, keyed `plain:<account>:<name>`
  async function plainChat(name: string) {
    const chatId = `plain:${accountId}:${name}`;
    await database.createPlain(chatId, owner);
    await app.chats.refreshList();

    return chatId;
  }

  function screen(chatId: string) {
    const state = new ChatState({
      chats: app.chats,
      lists: app.lists,
      research: app.research,
      reminders: app.reminders,
      settings: app.settings,
      chatId,
    });
    cleanups.push(state.open());

    return state;
  }

  return {
    pwa,
    ...app,
    database,
    accountId,
    owner,
    bella,
    chatModels,
    addRow,
    push,
    changed,
    sent,
    plainChat,
    screen,
  };
}

const STEP = {
  tool: "web-search",
  label: "Web search",
  detail: "OVH invoice terms",
  startedAt: 61_000,
};

describe("ChatViewModelTest", () => {
  test("the open stream acks its check and each ping", async () => {
    const { pwa, foreground, accountId } = await signedIn({ foreground: false });
    const { liveStream } = pwa.gateway;
    // the gateway's listener of the page's stream, which its 25 s timer sends each ping to
    const listeners: Parameters<typeof liveStream.subscribe>[1][] = [];
    const subscribe = liveStream.subscribe;
    liveStream.subscribe = (id, listener) => {
      listeners.push(listener);
      return subscribe(id, listener);
    };
    const acks = () => pwa.requests.filter((request) => request.path === "/api/stream/ack");

    foreground.value = true;
    await waitUntil(() => acks().length === 1);
    // the acked stream counts toward presence
    await waitUntil(() => pwa.gateway.assistant.presence.at(-1)?.[0] === accountId);

    listeners[0]?.({ type: "ping" });

    await waitUntil(() => acks().length === 2);
    expect(acks().map((request) => request.method)).toEqual(["POST", "POST"]);
  });

  test("BellaClaw chat shows its history by author, images as placeholders, and an open stream", async () => {
    const { bella, accountId, addRow, database, screen } = await signedIn();
    await addRow(bella, "user", "!status");
    await addRow(bella, "assistant", "All good.");
    await addRow(bella, "user", "Look", {
      attachments: [
        { id: "m1", mimeType: "image/jpeg", channel: "app" },
        { id: "m2", mimeType: "image/jpeg", channel: "signal" },
      ],
    });
    await database.db.insert(appMediaTable).values({
      id: "m1",
      accountId,
      conversationKey: bella,
      mimeType: "image/jpeg",
      createdAt: new Date(1_000),
    });
    const chat = screen(BELLACLAW_CHAT_ID);

    const state = await until(chat.uiState, (ui) => messages(ui).length === 3 && ui.isStreamOpen);

    expect(state.kind).toBe("bellaclaw");
    expect(messages(state).map((message) => message.text)).toEqual([
      "Look",
      "All good.",
      "!status",
    ]);
    expect(messages(state).map((message) => message.author)).toEqual([
      EAuthor.User,
      EAuthor.Assistant,
      EAuthor.User,
    ]);
    expect(messages(state)[0]?.images).toEqual([
      { mediaId: "m1", mimeType: "image/jpeg", local: undefined },
      { mediaId: undefined, mimeType: "image/jpeg", local: undefined },
    ]);
    expect(liveCard(state)).toBeUndefined();
  });

  test("history's images download once and stay until the session ends, and a gone one stays a placeholder", async () => {
    const { pwa, bella, accountId, addRow, database, screen, accounts } = await signedIn();
    const photo = new Uint8Array([1, 2, 3]);
    await pwa.gateway.assistant.internalApi.uploadMedia(
      accountId,
      bella,
      "image/jpeg",
      new Response(photo).body,
    );
    await addRow(bella, "user", "Look", {
      attachments: [
        { id: "media-1", mimeType: "image/jpeg", channel: "app" },
        { id: "media-2", mimeType: "image/jpeg", channel: "app" },
      ],
    });

    for (const id of ["media-1", "media-2"]) {
      await database.db.insert(appMediaTable).values({
        id,
        accountId,
        conversationKey: bella,
        mimeType: "image/jpeg",
        createdAt: new Date(1_000),
      });
    }

    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => messages(ui).length === 1);
    const downloads = () =>
      pwa.requests.filter((request) => request.path.includes("/media/")).length;

    const image = await chat.image("media-1");
    expect(new Uint8Array(await (image ?? new Blob()).arrayBuffer())).toEqual(photo);
    expect(await chat.image("media-1")).toBe(image);
    expect(downloads()).toBe(1);
    expect(await chat.image("media-2")).toBeUndefined();
    expect(await chat.image("media-2")).toBeUndefined();
    expect(downloads()).toBe(2);

    await accounts.signOut();
    await accounts.signIn("ada", PASSWORD);
    await until(chat.uiState, (ui) => messages(ui).length === 1);

    expect(await chat.image("media-1")).not.toBe(image);
    expect(downloads()).toBe(3);
  });

  test("history shows the newest 50 rows and pages older ones as the reader scrolls up", async () => {
    const { bella, addRow, screen } = await signedIn();

    for (let index = 1; index <= 60; index++) {
      await addRow(bella, "assistant", `row ${index}`);
    }

    const chat = screen(BELLACLAW_CHAT_ID);

    const first = await until(chat.uiState, (ui) => messages(ui).length === 50);
    expect(messages(first).at(-1)?.text).toBe("row 11");

    chat.loadOlder();

    const paged = await until(chat.uiState, (ui) => messages(ui).length === 60);
    expect(messages(paged).at(-1)?.text).toBe("row 1");
    expect(messages(paged)[0]?.text).toBe("row 60");
  });

  test("a reply's live card shows its steps as they run and end, and stays the same card below the reply", async () => {
    const { bella, addRow, push, changed, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isStreamOpen);

    push({ type: "typing", conversationKey: bella, typing: true });
    const typing = liveCard(await until(chat.uiState, (ui) => liveCard(ui) !== undefined));
    expect(typing?.rows).toEqual([]);

    push({ type: "step", conversationKey: bella, stepId: "s1", state: "started", ...STEP });
    const running = liveCard(
      await until(chat.uiState, (ui) => (liveCard(ui)?.rows.length ?? 0) > 0),
    );
    expect(running?.key).toBe(typing?.key ?? "");
    expect(running?.rows).toEqual([
      { kind: "step", step: { ...STEP, durationMs: undefined, failed: false } },
    ]);

    push({
      type: "step",
      conversationKey: bella,
      stepId: "s1",
      state: "completed",
      durationMs: 2_100,
      ...STEP,
    });
    const done = liveCard(await until(chat.uiState, (ui) => liveCard(ui)?.rows.length === 2));
    expect(done?.rows).toEqual([
      { kind: "step", step: { ...STEP, durationMs: 2_100, failed: false } },
      { kind: "thinking" },
    ]);

    // typing ends before the reply lands; the card waits for it, then shows below it under the same key
    push({ type: "typing", conversationKey: bella, typing: false });
    const ended = liveCard(await until(chat.uiState, (ui) => liveCard(ui)?.rows.length === 1));
    expect(ended?.key).toBe(typing?.key ?? "");
    await addRow(bella, "assistant", "Due Nov 28.", {
      steps: [{ ...STEP, durationMs: 2_100, failed: false }],
    });
    await changed();

    const replied = await until(chat.uiState, (ui) => messages(ui).length > 0);
    expect(liveCard(replied)).toBeUndefined();
    expect(replied.rows.slice(0, 2).map((row) => row.key)).toEqual([
      typing?.key ?? "",
      `message-${messages(replied)[0]?.id}`,
    ]);
  });

  test("a reconnect mid-turn keeps the live card and its steps while the turn replays", async () => {
    const { pwa, bella, push, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isStreamOpen);
    const step = {
      type: "step",
      conversationKey: bella,
      stepId: "s1",
      state: "completed",
      durationMs: 2_100,
      ...STEP,
    };
    const searched: TActivityRow = {
      kind: "step",
      step: { ...STEP, durationMs: 2_100, failed: false },
    };

    push({ type: "typing", conversationKey: bella, typing: true });
    push(step);
    const before = liveCard(await until(chat.uiState, (ui) => liveCard(ui)?.rows.length === 2));

    // the gateway's stream to the assistant drops: a check ends typing; the card keeps its step
    const streams = pwa.gateway.assistant.streams.length;
    pwa.gateway.assistant.drop();
    const checked = liveCard(await until(chat.uiState, (ui) => liveCard(ui)?.rows.length === 1));
    expect(checked?.key).toBe(before?.key ?? "");
    expect(checked?.rows).toEqual([searched]);

    // the turn replays: the same card types again
    const opened = {
      get value() {
        return pwa.gateway.assistant.streams.length;
      },
      subscribe: () => () => {},
    };
    await until(opened, (count) => count > streams);
    push({ type: "typing", conversationKey: bella, typing: true });
    push(step);
    const replayed = liveCard(await until(chat.uiState, (ui) => liveCard(ui)?.rows.length === 2));
    expect(replayed?.key).toBe(before?.key ?? "");
    expect(replayed?.rows).toEqual([searched, { kind: "thinking" }]);
  });

  test("a reply shows the steps history gives it, the pause between them and how long they took", async () => {
    const { bella, addRow, screen } = await signedIn();
    await addRow(bella, "assistant", "Due Nov 28.", {
      steps: [
        {
          tool: "delegate-memory",
          label: "Delegate memory",
          detail: "Find the OVH billing day",
          startedAt: 1_000,
          durationMs: 500,
          failed: false,
        },
        {
          tool: "web-search",
          label: "Web search",
          detail: "",
          startedAt: 3_500,
          durationMs: 300,
          failed: true,
        },
      ],
    });
    const chat = screen(BELLACLAW_CHAT_ID);

    const state = await until(chat.uiState, (ui) => ui.rows.length > 0);
    const row = state.rows.find((candidate) => candidate.kind === "activity");

    expect(row?.kind === "activity" && row.rows).toEqual([
      {
        kind: "step",
        step: {
          tool: "delegate-memory",
          label: "Delegate memory",
          detail: "Find the OVH billing day",
          startedAt: 1_000,
          durationMs: 500,
          failed: false,
        },
      },
      { kind: "thought", seconds: 2 },
      {
        kind: "step",
        step: {
          tool: "web-search",
          label: "Web search",
          detail: "",
          startedAt: 3_500,
          durationMs: 300,
          failed: true,
        },
      },
    ]);
    // the steps ran 2.8 s, from the first start to the last end
    expect(row?.kind === "activity" && row.seconds).toBe(3);
  });

  test("a command's rows are one folded card in place of the request, and a tap keeps it open", async () => {
    const { bella, addRow, changed, screen } = await signedIn();
    await addRow(bella, "user", "!status");
    await addRow(bella, "user", "!connector list", {
      command: { runId: "r1", name: "connector", state: "done", outcome: "1 connector" },
    });
    await addRow(bella, "assistant", "github: Active", {
      command: {
        runId: "r1",
        name: "connector",
        state: "done",
        outcome: "1 connector",
        rows: [
          {
            title: "github",
            status: { label: "Active", tone: "good" },
            detail: "https://api.example.com/mcp/",
          },
        ],
      },
    });
    const chat = screen(BELLACLAW_CHAT_ID);

    const state = await until(chat.uiState, (ui) => cards(ui).length === 1);

    // a row without a run keeps its bubble
    expect(messages(state).map((message) => message.text)).toEqual(["!status"]);
    const card = cards(state)[0];
    expect(card?.kind === "command" && card.header).toBe("!connector list");
    expect(card?.kind === "command" && card.state).toBe(ECommandState.Done);
    expect(card?.kind === "command" && card.outcome).toBe("1 connector");
    expect(card?.kind === "command" && card.isFolded).toBe(true);
    expect(card?.kind === "command" && card.lines[0]?.rows).toEqual([
      {
        title: "github",
        status: { label: "Active", tone: ECommandTone.Good },
        detail: "https://api.example.com/mcp/",
      },
    ]);

    chat.toggleCard(card?.key ?? "");
    await until(chat.uiState, (ui) => cards(ui)[0]?.kind === "command" && !cards(ui)[0]?.isFolded);
    await addRow(bella, "assistant", "Anything else?");
    await changed();

    const after = await until(chat.uiState, (ui) => messages(ui).length === 2);
    const kept = cards(after)[0];
    expect(kept?.kind === "command" && kept.isFolded).toBe(false);
  });

  test("the open chat loads on the next check after its first read failed", async () => {
    const { pwa, bella, addRow, screen } = await signedIn();
    await addRow(bella, "assistant", "Hi");
    const path = `/api/conversations/${bella}/messages`;
    pwa.browser.failing.push(path);
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isStreamOpen && !pwa.browser.failing.includes(path));

    pwa.gateway.assistant.drop();

    const state = await until(chat.uiState, (ui) => messages(ui).length === 1);
    expect(messages(state)[0]?.text).toBe("Hi");
  });

  test("a read that fails again after the page comes back is tried again", async () => {
    const { pwa, foreground, bella, addRow, screen } = await signedIn({ retryMs: 200 });
    await addRow(bella, "assistant", "Hi");
    const path = `/api/conversations/${bella}/messages`;
    const hideAndShow = () => {
      foreground.value = false;
      foreground.value = true;
    };
    pwa.browser.failing.push(path, path, path, path);
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, () => pwa.browser.failing.length === 3);

    // the page hides while the retry waits; the first read after it fails too
    hideAndShow();
    await until(chat.uiState, () => pwa.browser.failing.length === 2);

    // the page hides while the retry's read is in flight; that read and the first after it fail
    pwa.browser.beforeFetch = async (requested) => {
      if (requested === path) {
        pwa.browser.beforeFetch = undefined;
        hideAndShow();
        await Bun.sleep(20);
      }
    };

    const state = await until(chat.uiState, (ui) => messages(ui).length === 1);
    expect(messages(state)[0]?.text).toBe("Hi");
    expect(pwa.browser.failing).toEqual([]);
  });

  test("the list loads after its first read failed while the stream stays open", async () => {
    const { pwa, database, owner, accountId, addRow } = await signedIn({ foreground: false });
    const chatId = `plain:${accountId}:k1`;
    await database.createPlain(chatId, owner);
    await addRow(chatId, "assistant", "Hi");
    pwa.browser.failing.push("/api/conversations");
    const app = pwa.start();
    await app.accounts.restore();
    app.foreground.value = true;
    cleanups.push(() => {
      app.foreground.value = false;
    });
    const chat = new ChatState({
      chats: app.chats,
      lists: app.lists,
      research: app.research,
      reminders: app.reminders,
      settings: app.settings,
      chatId,
    });
    cleanups.push(chat.open());

    const loaded = await until(chat.uiState, (ui) => messages(ui).length === 1);

    expect(messages(loaded)[0]?.text).toBe("Hi");
    expect(pwa.requests.filter((request) => request.path === "/api/stream").length).toBe(1);
  });

  test("a deleted chat closes its screen", async () => {
    const { database, owner, accountId, push, screen } = await signedIn();
    const chatId = `plain:${accountId}:k1`;
    await database.createPlain(chatId, owner);
    const chat = screen(chatId);
    await until(chat.uiState, (ui) => ui.kind === "plain" && ui.isStreamOpen && !ui.isMissing);

    await database.removeConversation(chatId);
    push({ type: "deleted", conversationKey: chatId });

    await until(chat.uiState, (ui) => ui.isMissing);
  });

  test("a reply shows once and stays when a removed row reloads the history", async () => {
    const { bella, addRow, database, push, changed, screen } = await signedIn();
    const removed = await addRow(bella, "user", "Hello");
    await addRow(bella, "assistant", "Kept");
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => messages(ui).length === 2 && ui.isStreamOpen);

    push({ type: "reply", conversationKey: bella, text: "Open this link to sign in" });

    const shown = await until(chat.uiState, (ui) => messages(ui).length === 3);
    expect(
      messages(shown).filter((message) => message.text === "Open this link to sign in").length,
    ).toBe(1);
    expect(messages(shown)[0]?.author).toBe(EAuthor.Assistant);

    await database.deleteRow(removed);
    await changed(true);

    const reloaded = await until(chat.uiState, (ui) => messages(ui).length === 2);
    expect(new Set(messages(reloaded).map((message) => message.text))).toEqual(
      new Set(["Kept", "Open this link to sign in"]),
    );
  });

  test("the stream is open in the foreground only", async () => {
    const { pwa, foreground, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isStreamOpen);

    foreground.value = false;
    await until(chat.uiState, (ui) => !ui.isStreamOpen);
    foreground.value = true;

    await until(chat.uiState, (ui) => ui.isStreamOpen);
    expect(pwa.requests.filter((request) => request.path === "/api/stream").length).toBe(2);
  });

  test("an image sends without text, shows at once from the picked file, uploads, then posts with the upload's answer", async () => {
    const { pwa, bella, accountId, addRow, changed, database, sent, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.isStreamOpen);
    const file = new Blob([PHOTO], { type: "image/jpeg" });

    chat.onAttach([file]);
    await until(chat.uiState, (ui) => ui.attachments[0]?.file === file && ui.canSend);
    chat.send();

    const shown = await until(chat.uiState, (ui) => messages(ui).length === 1);
    expect(messages(shown)[0]?.images).toEqual([
      { mediaId: undefined, mimeType: "image/jpeg", local: file },
    ]);
    expect(shown.attachments).toEqual([]);
    const body = await sent(1);
    const upload = pwa.gateway.assistant.uploads[0];
    expect(upload?.mimeType).toBe("image/jpeg");
    expect(new Uint8Array(upload?.data ?? new ArrayBuffer(0))).toEqual(PHOTO);
    expect(body.text).toBe("");
    expect(body.images).toEqual([{ id: "media-1", mimeType: "image/jpeg" }]);

    await database.db.insert(appMediaTable).values({
      id: "media-1",
      accountId,
      conversationKey: bella,
      mimeType: "image/jpeg",
      createdAt: new Date(1_000),
    });
    await addRow(bella, "user", "", {
      clientMessageId: body.clientMessageId,
      attachments: [{ id: "media-1", mimeType: "image/jpeg", channel: "app" }],
    });
    await changed();

    await until(chat.uiState, (ui) => messages(ui)[0]?.images[0]?.mediaId === "media-1");
    // kept from the upload, so it shows without a download
    const image = await chat.image("media-1");
    expect(new Uint8Array(await (image ?? new Blob()).arrayBuffer())).toEqual(PHOTO);
    expect(pwa.requests.filter((request) => request.path.includes("/media/")).length).toBe(0);
  });

  test("a refused upload shows the server's text, and a retry after a failed post does not upload again", async () => {
    const { pwa, sent, screen } = await signedIn();
    const assistant = pwa.gateway.assistant;
    const upload = assistant.internalApi.uploadMedia;
    assistant.internalApi.uploadMedia = async () => {
      assistant.internalApi.uploadMedia = upload;

      return { error: "The image is over 5 MB", status: 413 };
    };
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend);
    chat.onAttach([new Blob([PHOTO], { type: "image/png" })]);
    await until(chat.uiState, (ui) => ui.attachments.length === 1 && ui.canSend);
    chat.send();

    const failed = await until(
      chat.uiState,
      (ui) => messages(ui)[0]?.sendState === ESendState.Failed,
    );
    const message = messages(failed)[0];
    expect(message?.failure).toBe("The image is over 5 MB");

    const send = assistant.internalApi.sendMessage;
    assistant.internalApi.sendMessage = async () => {
      assistant.internalApi.sendMessage = send;

      return { error: "Unavailable", status: 502 };
    };
    chat.retry(message?.id ?? "");
    await until(
      chat.uiState,
      (ui) =>
        assistant.uploads.length === 1 &&
        messages(ui)[0]?.sendState === ESendState.Failed &&
        messages(ui)[0]?.failure === undefined,
    );

    chat.retry(message?.id ?? "");
    const body = await sent(1);
    await until(chat.uiState, (ui) => messages(ui)[0]?.sendState !== ESendState.Failed);
    expect(body.images).toEqual([{ id: "media-1", mimeType: "image/png" }]);
    expect(assistant.uploads.length).toBe(1);
  });

  test("an image over 5 MB or of a type the server does not take is refused on the phone", async () => {
    const { screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    const ok = new Blob([PHOTO], { type: "image/webp" });
    chat.onAttach([ok]);
    await until(chat.uiState, (ui) => ui.attachments[0]?.file === ok);

    chat.onAttach([new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/jpeg" })]);

    const tooLarge = await until(
      chat.uiState,
      (ui) => ui.attachmentRefusal === EImageRefusal.TooLarge,
    );
    expect(tooLarge.attachments.length).toBe(1);
    expect(tooLarge.attachments[0]?.file).toBe(ok);
    chat.onAttach([new Blob([PHOTO], { type: "image/heic" })]);
    await until(chat.uiState, (ui) => ui.attachmentRefusal === EImageRefusal.UnsupportedType);
    chat.onRemoveAttachment(0);
    await until(
      chat.uiState,
      (ui) => ui.attachments.length === 0 && ui.attachmentRefusal === undefined,
    );
  });

  test("several picked images attach in pick order, a second pick adds to them, and a removed one leaves the others", async () => {
    const { screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);

    chat.onAttach([
      new Blob([PHOTO], { type: "image/jpeg" }),
      new Blob([PHOTO], { type: "image/png" }),
    ]);
    await until(chat.uiState, (ui) => ui.attachments.length === 2);
    chat.onAttach([new Blob([PHOTO], { type: "image/webp" })]);

    const added = await until(chat.uiState, (ui) => ui.attachments.length === 3);
    expect(added.attachments.map((image) => image.mimeType)).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    chat.onRemoveAttachment(1);
    const removed = await until(chat.uiState, (ui) => ui.attachments.length === 2);
    expect(removed.attachments.map((image) => image.mimeType)).toEqual([
      "image/jpeg",
      "image/webp",
    ]);
  });

  test("a refused file in a pick leaves the others attached, and an 11th image is dropped with the limit refusal", async () => {
    const { screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);

    chat.onAttach([
      new Blob([PHOTO], { type: "image/jpeg" }),
      new Blob([PHOTO], { type: "image/heic" }),
      new Blob([PHOTO], { type: "image/png" }),
    ]);

    const refused = await until(
      chat.uiState,
      (ui) => ui.attachmentRefusal === EImageRefusal.UnsupportedType,
    );
    expect(refused.attachments.map((image) => image.mimeType)).toEqual(["image/jpeg", "image/png"]);
    chat.onAttach(Array.from({ length: 9 }, () => new Blob([PHOTO], { type: "image/gif" })));
    const full = await until(chat.uiState, (ui) => ui.attachmentRefusal === EImageRefusal.TooMany);
    expect(full.attachments.length).toBe(10);
  });

  test("several images send in pick order, uploaded one after another, then posted in one message", async () => {
    const { pwa, sent, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend);
    chat.onDraftChange("Look");
    chat.onAttach([
      new Blob([PHOTO], { type: "image/jpeg" }),
      new Blob([PHOTO], { type: "image/png" }),
      new Blob([PHOTO], { type: "image/webp" }),
    ]);
    await until(chat.uiState, (ui) => ui.attachments.length === 3 && ui.canSend);

    chat.send();

    const shown = await until(chat.uiState, (ui) => messages(ui).length === 1);
    expect(messages(shown)[0]?.images.map((image) => image.mimeType)).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    const body = await sent(1);
    expect(pwa.gateway.assistant.uploads.map((upload) => upload.mimeType)).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    expect(body.text).toBe("Look");
    expect(body.images).toEqual([
      { id: "media-1", mimeType: "image/jpeg" },
      { id: "media-2", mimeType: "image/png" },
      { id: "media-3", mimeType: "image/webp" },
    ]);
  });

  test("a retry after a failed upload uploads only the images not yet uploaded", async () => {
    const { pwa, sent, screen } = await signedIn();
    const assistant = pwa.gateway.assistant;
    const upload = assistant.internalApi.uploadMedia;
    let calls = 0;
    // the second upload fails once
    assistant.internalApi.uploadMedia = async (...args) => {
      calls += 1;

      if (calls === 2) {
        return { error: "Unavailable", status: 502 };
      }

      return upload(...args);
    };
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend);
    chat.onAttach([
      new Blob([PHOTO], { type: "image/jpeg" }),
      new Blob([PHOTO], { type: "image/png" }),
    ]);
    await until(chat.uiState, (ui) => ui.attachments.length === 2 && ui.canSend);
    chat.send();

    const failed = await until(
      chat.uiState,
      (ui) => messages(ui)[0]?.sendState === ESendState.Failed,
    );
    expect(assistant.uploads.length).toBe(1);
    const id = messages(failed)[0]?.id ?? "";
    chat.retry(id);

    const body = await sent(1);
    expect(assistant.uploads.map((image) => image.mimeType)).toEqual(["image/jpeg", "image/png"]);
    expect(body.clientMessageId).toBe(id);
    expect(body.images).toEqual([
      { id: "media-1", mimeType: "image/jpeg" },
      { id: "media-2", mimeType: "image/png" },
    ]);
  });

  test("a send shows pending, then the stored row and the reply the stream announces", async () => {
    const { bella, addRow, changed, push, sent, screen } = await signedIn();
    await addRow(bella, "assistant", "Hi");
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => messages(ui).length === 1 && ui.isStreamOpen);

    chat.onDraftChange("  Ship it  ");
    chat.send();

    const pending = await until(chat.uiState, (ui) =>
      messages(ui).some((message) => message.sendState === ESendState.Pending),
    );
    expect(pending.draft).toBe("");
    expect(messages(pending)[0]?.text).toBe("Ship it");
    const body = await sent(1);
    expect(body.text).toBe("Ship it");
    expect(body.model).toBeUndefined();

    push({ type: "typing", conversationKey: bella, typing: true });
    await until(chat.uiState, (ui) => liveCard(ui) !== undefined);
    await addRow(bella, "user", "Ship it", { clientMessageId: body.clientMessageId });
    await addRow(bella, "assistant", "Shipped.");
    push({ type: "typing", conversationKey: bella, typing: false });
    await changed();

    const stored = await until(
      chat.uiState,
      (ui) => messages(ui).length === 3 && liveCard(ui) === undefined,
    );
    expect(messages(stored).map((message) => message.text)).toEqual(["Shipped.", "Ship it", "Hi"]);
    expect(new Set(messages(stored).map((message) => message.sendState))).toEqual(
      new Set([ESendState.Stored]),
    );
  });

  test("a sent message keeps its key once the server has it", async () => {
    const { bella, addRow, changed, sent, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isStreamOpen);

    chat.onDraftChange("Ship it");
    chat.send();

    const pending = await until(chat.uiState, (ui) =>
      messages(ui).some((message) => message.sendState === ESendState.Pending),
    );
    const body = await sent(1);
    await addRow(bella, "user", "Ship it", { clientMessageId: body.clientMessageId });
    await changed();

    // history's row, with the server's id, in place of the sent copy
    const stored = await until(chat.uiState, (ui) => {
      const message = messages(ui)[0];
      return (
        messages(ui).length === 1 && message !== undefined && message.id !== body.clientMessageId
      );
    });
    expect(stored.rows.map((row) => row.key)).toEqual(pending.rows.map((row) => row.key));
  });

  test("a bot's chat shows under its name and icon and its sends name no model", async () => {
    const { chats, database, owner, accountId, sent, screen } = await signedIn();
    const key = `agent:${accountId}:cook`;
    await database.createAgent(key, owner, "Cook");
    await chats.refreshList();
    const chat = screen(key);
    const state = await until(chat.uiState, (ui) => ui.title === "Cook" && ui.isReadyToSend);
    expect(state.kind).toBe("bot");
    expect(state.botIcon).toBe(EBotIcon.BakeryDining);

    chat.onDraftChange("Soup tonight?");
    chat.send();

    const body = await sent(1);
    expect(body.text).toBe("Soup tonight?");
    expect("model" in body).toBe(false);
  });

  test("a refused send shows the server's text and a retry sends it again with the same id", async () => {
    const { pwa, sent, plainChat, screen } = await signedIn();
    const assistant = pwa.gateway.assistant;
    const send = assistant.internalApi.sendMessage;
    assistant.internalApi.sendMessage = async (accountId, conversationKey, message) => {
      assistant.internalApi.sendMessage = send;
      await send(accountId, conversationKey, message);

      return { error: "The provider has no API key", status: 400 };
    };
    const chat = screen(await plainChat("k1"));
    await until(chat.uiState, (ui) => ui.isReadyToSend);

    chat.onDraftChange("Hello");
    chat.send();

    const failed = await until(chat.uiState, (ui) =>
      messages(ui).some((message) => message.sendState === ESendState.Failed),
    );
    const message = messages(failed)[0];
    expect(message?.failure).toBe("The provider has no API key");
    const first = await sent(1);
    expect(first.model).toEqual({
      provider: "opencode-go",
      model: "kimi-k3.1-pro",
      effort: "medium",
    });

    chat.retry(message?.id ?? "");

    expect((await sent(2)).clientMessageId).toBe(first.clientMessageId);
    await until(chat.uiState, (ui) => messages(ui)[0]?.sendState === ESendState.Stored);
  });

  test("a command send shows an open pending card that stays the same card as its run goes on, and folds once it finishes", async () => {
    const { bella, addRow, changed, sent, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.commands.length > 0);

    chat.onDraftChange("!update");
    chat.send();

    const sending = await until(chat.uiState, (ui) => cards(ui).length > 0);
    expect(messages(sending)).toEqual([]);
    const pending = cards(sending)[0];
    expect(pending?.kind === "command" && pending.header).toBe("!update");
    expect(pending?.kind === "command" && pending.state).toBe(ECommandState.Running);
    expect(pending?.kind === "command" && pending.isFolded).toBe(false);
    const id = (await sent(1)).clientMessageId;
    const running = { runId: "r2", name: "update", state: "running", outcome: "checking" };
    await addRow(bella, "user", "!update", { clientMessageId: id, command: running });
    await addRow(bella, "assistant", "Checking for an update.", { command: running });
    await changed();

    const runningCard = (
      await until(chat.uiState, (ui) => {
        const card = cards(ui)[0];

        return card?.kind === "command" && card.lines.length === 1;
      })
    ).rows.find((row) => row.kind === "command");
    expect(runningCard?.key).toBe(pending?.key ?? "");
    expect(runningCard?.kind === "command" && runningCard.outcome).toBe("checking");
    expect(runningCard?.kind === "command" && runningCard.isFolded).toBe(false);

    await addRow(bella, "assistant", "Updated to 3f9c2a1.", {
      command: { runId: "r2", name: "update", state: "done", outcome: "updated to 3f9c2a1" },
    });
    await changed();

    const done = (
      await until(chat.uiState, (ui) => {
        const card = cards(ui)[0];

        return card?.kind === "command" && card.state === ECommandState.Done;
      })
    ).rows.find((row) => row.kind === "command");
    expect(done?.kind === "command" && done.lines.map((line) => line.text)).toEqual([
      "Checking for an update.",
      "Updated to 3f9c2a1.",
    ]);
    expect(done?.kind === "command" && done.isFolded).toBe(true);
    expect(chat.uiState.value.rows.filter((row) => row.kind === "item").length).toBe(0);
  });

  test("a pending command in a bot's chat is a command card", async () => {
    const { chats, database, owner, accountId, screen } = await signedIn();
    const key = `agent:${accountId}:cook`;
    await database.createAgent(key, owner, "Cook");
    await chats.refreshList();
    const chat = screen(key);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.commands.length > 0);

    chat.onDraftChange("!update");
    chat.send();

    const sending = await until(chat.uiState, (ui) => cards(ui).length > 0);
    expect(messages(sending)).toEqual([]);
    const pending = cards(sending)[0];
    expect(pending?.kind === "command" && pending.header).toBe("!update");
    expect(pending?.kind === "command" && pending.state).toBe(ECommandState.Running);
  });

  test("a command send that starts a model turn becomes a bubble once history has it", async () => {
    const { bella, addRow, changed, sent, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.commands.length > 0);

    chat.onDraftChange("!mcp-prompt github review");
    chat.send();
    await until(chat.uiState, (ui) => cards(ui).length > 0);
    await addRow(bella, "user", "!mcp-prompt github review", {
      clientMessageId: (await sent(1)).clientMessageId,
    });
    await changed();

    const stored = await until(chat.uiState, (ui) => messages(ui).length > 0);
    expect(cards(stored)).toEqual([]);
    expect(messages(stored).map((message) => message.text)).toEqual(["!mcp-prompt github review"]);
  });

  test("a refused command send shows the failure in its card and a retry sends it again", async () => {
    const { pwa, sent, screen } = await signedIn();
    const assistant = pwa.gateway.assistant;
    const send = assistant.internalApi.sendMessage;
    assistant.internalApi.sendMessage = async (accountId, conversationKey, message) => {
      assistant.internalApi.sendMessage = send;
      await send(accountId, conversationKey, message);

      return { error: "Connectors are off", status: 400 };
    };
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.commands.length > 0);

    chat.onDraftChange("!connector list");
    chat.send();

    const failed = (
      await until(chat.uiState, (ui) => {
        const card = cards(ui)[0];

        return card?.kind === "command" && card.sendState === ESendState.Failed;
      })
    ).rows.find((row) => row.kind === "command");
    expect(failed?.kind === "command" && failed.state).toBe(ECommandState.Failed);
    expect(failed?.kind === "command" && failed.failure).toBe("Connectors are off");
    expect(failed?.kind === "command" && failed.isFolded).toBe(false);
    const first = (await sent(1)).clientMessageId;

    chat.retry((failed?.kind === "command" && failed.retryId) || "");

    expect((await sent(2)).clientMessageId).toBe(first);
    await until(chat.uiState, (ui) => {
      const card = cards(ui)[0];

      return card?.kind === "command" && card.sendState === ESendState.Stored;
    });
  });

  test("a confidential command reply that arrives while the send is pending sets its card's state", async () => {
    const { pwa, bella, push, sent, screen } = await signedIn();
    const assistant = pwa.gateway.assistant;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const send = assistant.internalApi.sendMessage;
    assistant.internalApi.sendMessage = async (accountId, conversationKey, message) => {
      const result = await send(accountId, conversationKey, message);
      await held;

      return result;
    };
    cleanups.push(release);
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.commands.length > 0);

    chat.onDraftChange("!ai-auth login openai");
    chat.send();
    const id = (await sent(1)).clientMessageId;
    push({
      type: "reply",
      conversationKey: bella,
      text: "Open this link to sign in",
      command: { runId: "r3", name: "ai-auth", state: "done", outcome: "login started" },
      clientMessageId: id,
    });

    const card = (
      await until(chat.uiState, (ui) => {
        const first = cards(ui)[0];

        return first?.kind === "command" && first.lines.length > 0;
      })
    ).rows.find((row) => row.kind === "command");
    expect(card?.kind === "command" && card.sendState).toBe(ESendState.Pending);
    expect(card?.kind === "command" && card.state).toBe(ECommandState.Done);
    expect(card?.kind === "command" && card.outcome).toBe("login started");
  });

  test("a confidential command reply shows in its card until the chat is read again", async () => {
    const { bella, addRow, changed, push, sent, screen, accounts } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.commands.length > 0);

    chat.onDraftChange("!ai-auth login openai");
    chat.send();
    const id = (await sent(1)).clientMessageId;
    const run = { runId: "r3", name: "ai-auth", state: "done", outcome: "login started" };
    push({
      type: "reply",
      conversationKey: bella,
      text: "Open this link to sign in",
      command: run,
      clientMessageId: id,
    });

    const replied = (
      await until(chat.uiState, (ui) => {
        const first = cards(ui)[0];

        return first?.kind === "command" && first.lines.length > 0;
      })
    ).rows.find((row) => row.kind === "command");
    expect(replied?.kind === "command" && replied.lines.map((line) => line.text)).toEqual([
      "Open this link to sign in",
    ]);
    expect(replied?.kind === "command" && replied.header).toBe("!ai-auth login openai");

    await addRow(bella, "user", "!ai-auth", { clientMessageId: id, command: run });
    await addRow(bella, "assistant", "login started", { command: run });
    await changed();

    const history = await until(chat.uiState, (ui) => {
      const first = cards(ui)[0];

      return first?.kind === "command" && first.header === "!ai-auth";
    });
    expect(messages(history)).toEqual([]);
    const stored = history.rows.find((row) => row.kind === "command");
    expect(stored?.key).toBe(replied?.key ?? "");
    expect(stored?.kind === "command" && stored.lines.map((line) => line.text)).toEqual([
      "Open this link to sign in",
    ]);

    // read again: a new session reads history only
    await accounts.signOut();
    await accounts.signIn("ada", PASSWORD);
    const reread = (
      await until(chat.uiState, (ui) => {
        const first = cards(ui)[0];

        return first?.kind === "command" && first.lines.length === 0;
      })
    ).rows.find((row) => row.kind === "command");
    expect(reread?.kind === "command" && reread.outcome).toBe("login started");
  });

  test("the list loads and Send becomes available after its first read failed while the stream stays open", async () => {
    const { pwa, bella, addRow } = await signedIn({ foreground: false });
    await addRow(bella, "assistant", "Hi");
    pwa.browser.failing.push("/api/conversations");
    const app = pwa.start({ retryMs: 1 });
    await app.accounts.restore();
    app.foreground.value = true;
    cleanups.push(() => {
      app.foreground.value = false;
    });
    const chat = new ChatState({
      chats: app.chats,
      lists: app.lists,
      research: app.research,
      reminders: app.reminders,
      settings: app.settings,
      chatId: BELLACLAW_CHAT_ID,
    });
    cleanups.push(chat.open());
    chat.onDraftChange("Hello");

    const loaded = await until(chat.uiState, (ui) => ui.canSend && messages(ui).length === 1);

    expect(messages(loaded)[0]?.text).toBe("Hi");
    expect(pwa.requests.filter((request) => request.path === "/api/stream").length).toBe(1);
  });

  test("the list loads and Send becomes available after a read that never answered", async () => {
    const { pwa, bella, addRow } = await signedIn({ foreground: false });
    await addRow(bella, "assistant", "Hi");
    hang(pwa, "GET", "/api/conversations");
    const chat = await loadedWithTimeout(pwa, BELLACLAW_CHAT_ID);
    chat.onDraftChange("Hello");

    const loaded = await until(chat.uiState, (ui) => ui.canSend && messages(ui).length === 1);

    expect(messages(loaded)[0]?.text).toBe("Hi");
  });

  test("a send that never got an answer turns failed, the next one goes out, and a retry sends it again with the same id", async () => {
    const { pwa, bella, sent } = await signedIn({ foreground: false });
    const chat = await loadedWithTimeout(pwa, BELLACLAW_CHAT_ID);
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.isStreamOpen);
    hang(pwa, "POST", `/api/conversations/${bella}/messages`);

    chat.onDraftChange("First");
    chat.send();
    chat.onDraftChange("Second");
    chat.send();

    const failed = await until(chat.uiState, (ui) =>
      messages(ui).some(
        (message) => message.text === "First" && message.sendState === ESendState.Failed,
      ),
    );
    expect((await sent(1)).text).toBe("Second");
    const first = messages(failed).find((message) => message.text === "First");

    chat.retry(first?.id ?? "");

    const again = await sent(2);
    expect(again.text).toBe("First");
    expect(again.clientMessageId).toBe(first?.id ?? "");
  });

  test("Send is disabled and the draft kept until the chat's conversation is known", async () => {
    const { foreground, sent, screen } = await signedIn({ foreground: false });
    const chat = screen(BELLACLAW_CHAT_ID);
    chat.onDraftChange("Hi");
    chat.send();

    const waiting = await until(chat.uiState, (ui) => ui.draft === "Hi");
    expect(waiting.canSend).toBe(false);

    foreground.value = true;
    await until(chat.uiState, (ui) => ui.canSend);
    chat.send();

    await until(chat.uiState, (ui) => ui.draft === "" && messages(ui).length === 1);
    expect((await sent(1)).text).toBe("Hi");
  });

  test("BellaClaw's chat gets the contacts once the stream opens, and reads them again on a contacts event", async () => {
    const { pwa, push, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);

    await until(chat.uiState, (ui) => ui.mentions[0]?.name === "Ola Nowak");

    pwa.gateway.assistant.internalApi.getMentions = async () => ({
      data: { mentions: [{ kind: "contact", id: "c2", name: "Wika", aliases: [] }] },
    });
    push({ type: "contacts" });

    const read = await until(chat.uiState, (ui) => ui.mentions[0]?.name === "Wika");
    expect(read.mentions).toEqual([{ name: "Wika", aliases: [] }]);
  });

  test("a plain chat has no contacts to mention", async () => {
    const { chats, plainChat, screen } = await signedIn();
    const chat = screen(await plainChat("k1"));
    await until(chats.mentions, (mentions) => mentions.length > 0);

    expect(chat.uiState.value.mentions).toEqual([]);
  });

  test("the picker lists every provider's models, and a tap puts the pick on the chat, kept on the page and going with its sends", async () => {
    const { chats, sent, plainChat, screen } = await signedIn({ isCodexUsable: true });
    const chatId = await plainChat("k1");
    const chat = screen(chatId);

    const opened = await openedPicker(chat);
    expect(loaded(opened).map((provider) => provider.id)).toEqual(["opencode-go", "openai-codex"]);
    expect(loaded(opened)[0]?.models.map((model) => model.name)).toEqual([
      "Kimi K3.1 Pro",
      "GLM 5",
    ]);
    expect(opened.selection).toEqual({
      providerId: "opencode-go",
      model: "kimi-k3.1-pro",
      effort: EEffort.Medium,
    });
    // another provider's model keeps the effort it supports; GLM 5 has no medium, so its first
    chat.onPickerModel("openai-codex", "gpt-5.5");
    const codex = await until(chat.uiState, (ui) => ui.picker?.selection?.model === "gpt-5.5");
    expect(codex.picker?.selection?.effort).toBe(EEffort.Medium);
    chat.onPickerModel("opencode-go", "glm-5");
    const glm = await until(chat.uiState, (ui) => ui.picker?.selection?.model === "glm-5");
    expect(glm.picker?.selection?.effort).toBe(EEffort.Low);
    expect(glm.picker?.efforts).toEqual([EEffort.Low, EEffort.High]);
    chat.onPickerEffort(EEffort.High);
    const picked: TModelChoice = {
      providerId: "opencode-go",
      model: "glm-5",
      effort: EEffort.High,
    };
    await until(chats.chat(chatId), (lookup) => Bun.deepEquals(modelOf(lookup), picked));

    const reopened = screen(chatId);
    expect((await openedPicker(reopened)).selection).toEqual(picked);
    reopened.dismissModelPicker();
    reopened.onDraftChange("Hi");
    await until(reopened.uiState, (ui) => ui.canSend);
    reopened.send();
    expect((await sent(1)).model).toEqual({
      provider: "opencode-go",
      model: "glm-5",
      effort: "high",
    });
  });

  test("a chat with no pick starts with the model used last on this page", async () => {
    const { chats, sent, plainChat, screen } = await signedIn();
    const firstId = await plainChat("k1");
    const secondId = await plainChat("k2");
    const first = screen(firstId);
    await openedPicker(first);
    first.onPickerModel("opencode-go", "glm-5");
    await until(chats.chat(firstId), (lookup) => modelOf(lookup)?.model === "glm-5");

    const second = screen(secondId);
    await until(second.uiState, (ui) => ui.isReadyToSend);
    second.onDraftChange("Hi");
    second.send();

    expect((await sent(1)).model).toEqual({
      provider: "opencode-go",
      model: "glm-5",
      effort: "low",
    });
  });

  test("a pick the list no longer offers shows nothing picked, and a tap on a model puts it on the chat and its sends", async () => {
    const { chats, chatModels, plainChat, screen, sent } = await signedIn({ isCodexUsable: true });
    const chatId = await plainChat("k1");
    const chat = screen(chatId);
    await openedPicker(chat);
    chat.onPickerModel("openai-codex", "gpt-5.5");
    // the effort is tapped once the pick shows
    await until(chat.uiState, (ui) => ui.picker?.selection?.model === "gpt-5.5");
    chat.onPickerEffort(EEffort.Xhigh);
    const codex: TModelChoice = {
      providerId: "openai-codex",
      model: "gpt-5.5",
      effort: EEffort.Xhigh,
    };
    await until(chats.chat(chatId), (lookup) => Bun.deepEquals(modelOf(lookup), codex));
    chat.dismissModelPicker();
    await until(chat.uiState, (ui) => !ui.isPickerOpen);

    chatModels.answer = { data: catalog() };
    chat.openModelPicker();

    // Codex is no longer connected, so the picker leaves it out and picks nothing, as the chat
    // still holds Codex
    const reopened = await until(
      chat.uiState,
      (ui) =>
        ui.isPickerOpen &&
        JSON.stringify(loaded(ui.picker).map((provider) => provider.id)) === '["opencode-go"]',
    );
    expect(reopened.picker?.selection).toBeUndefined();
    expect(modelOf(chats.chat(chatId).value)).toEqual(codex);
    chat.onPickerModel("opencode-go", "kimi-k3.1-pro");
    const kimi: TModelChoice = {
      providerId: "opencode-go",
      model: "kimi-k3.1-pro",
      effort: EEffort.Medium,
    };
    const picked = await until(chat.uiState, (ui) => ui.picker?.selection !== undefined);
    expect(picked.picker?.selection).toEqual(kimi);
    chat.dismissModelPicker();
    chat.onDraftChange("Hi");
    await until(chat.uiState, (ui) => ui.canSend);
    chat.send();
    expect((await sent(1)).model).toEqual({
      provider: "opencode-go",
      model: "kimi-k3.1-pro",
      effort: "medium",
    });
  });

  test("the picker shows the list it holds at once while reading it again", async () => {
    const { pwa, settings, plainChat, screen } = await signedIn();
    const chat = screen(await plainChat("k1"));
    await until(settings.settings, (snapshot) => snapshot.chatModels.kind === "loaded");
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    cleanups.push(release);
    pwa.gateway.assistant.internalApi.getModels = async () => {
      await held;

      return { data: catalog(true) };
    };

    chat.openModelPicker();

    const shown = await until(chat.uiState, (ui) => ui.isPickerOpen);
    expect(loaded(shown.picker).map((provider) => provider.id)).toEqual(["opencode-go"]);
    release();
    await until(chat.uiState, (ui) => loaded(ui.picker).length === 2);
  });

  test("a failed read of the list shows in the picker until Retry reads it", async () => {
    const { accounts, chatModels, plainChat, screen } = await signedIn();
    chatModels.answer = { error: "Unavailable", status: 502 };
    // the list fails from the session's start
    await accounts.signOut();
    await accounts.signIn("ada", PASSWORD);
    const chat = screen(await plainChat("k1"));

    chat.openModelPicker();

    const failed = await until(chat.uiState, (ui) => ui.picker?.providers.kind === "failed");
    expect(failed.picker?.selection).toBeUndefined();
    chatModels.answer = { data: catalog() };
    chat.retryModelPicker();
    const read = await until(chat.uiState, (ui) => ui.picker?.providers.kind === "loaded");
    expect(read.picker?.selection).toEqual({
      providerId: "opencode-go",
      model: "kimi-k3.1-pro",
      effort: EEffort.Medium,
    });
  });

  test("a plain chat waits for the account's models, read again when the chat or picker opens, then sends Main's model at an effort it supports", async () => {
    const { pwa, settings, sent, plainChat, screen } = await signedIn();
    pwa.models.model = { error: "Unavailable", status: 502 };
    const chatId = await plainChat("k1");
    settings.reloadModels();
    await until(settings.settings, (snapshot) => snapshot.models.kind === "failed");
    const chat = screen(chatId);
    // the read the chat's opening started
    await until(settings.settings, (snapshot) => snapshot.models.kind === "failed");
    await until(chat.uiState, (ui) => ui.kind === "plain");
    chat.onDraftChange("Hello");

    chat.send();

    expect((await until(chat.uiState, (ui) => ui.draft === "Hello")).canSend).toBe(false);

    // GLM 5 lists low and high, no medium
    pwa.models.model = { data: modelAnswer("glm-5") };
    chat.openModelPicker();
    await until(chat.uiState, (ui) => ui.canSend);
    chat.dismissModelPicker();
    chat.send();

    expect((await sent(1)).model).toEqual({
      provider: "opencode-go",
      model: "glm-5",
      effort: "low",
    });
  });

  test("a blank draft does not send", async () => {
    const { sent, screen } = await signedIn();
    const chat = screen(BELLACLAW_CHAT_ID);
    chat.onDraftChange("   ");
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.draft === "   ");
    chat.send();
    chat.onDraftChange("Hello");
    await until(chat.uiState, (ui) => ui.canSend);
    chat.send();

    expect((await sent(1)).text).toBe("Hello");
  });

  const historyMessage = (id: string, sentAt: number) => ({
    id,
    chatId: "chat",
    author: EAuthor.User,
    text: id,
    sentAt,
    images: [],
    steps: [],
    scheduled: false,
    finishedList: undefined,
    doneReminder: undefined,
    command: undefined,
    clientMessageId: undefined,
    sendState: ESendState.Stored,
    failure: undefined,
  });

  test("only consecutive identical scheduled deliveries on the same day fold", () => {
    const now = new Date(2026, 10, 19, 12).getTime();
    const delivery = { ...historyMessage("a", now), author: EAuthor.Assistant, scheduled: true };
    const rows = chatRows([
      delivery,
      { ...delivery, id: "b" },
      { ...delivery, id: "c", text: "different" },
      historyMessage("d", now),
      { ...delivery, id: "e" },
      { ...delivery, id: "f", sentAt: now + 86_400_000 },
    ]);
    expect(rows.filter((row) => row.kind === "item" && row.repeat).map((row) => row.key)).toEqual([
      "message-b",
    ]);
  });

  test("day rows get distinct keys when one date heads two sections", () => {
    const now = new Date(2026, 10, 19, 12).getTime();
    const earlier = now - 2 * 86_400_000;
    const days = chatRows([
      historyMessage("a", now),
      historyMessage("b", earlier),
      historyMessage("c", now),
    ])
      .reverse()
      .filter((row) => row.kind === "day");

    expect(days.map((row) => row.kind === "day" && row.day)).toEqual([
      new Date(2026, 10, 19).getTime(),
      new Date(2026, 10, 17).getTime(),
      new Date(2026, 10, 19).getTime(),
    ]);
    expect(new Set(days.map((row) => row.key)).size).toBe(days.length);
  });
});

const HOUR = 3_600_000;

describe("ChatListsTest", () => {
  // every item of listId ticked
  async function finish(
    database: Awaited<ReturnType<typeof signedIn>>["database"],
    listId: string,
  ) {
    await database.db
      .update(listItemsTable)
      .set({ done: true })
      .where(eq(listItemsTable.listId, listId));
  }

  test("the pill shows the list that ends first", async () => {
    const { database, owner, now, push, screen } = await signedIn();
    // the gateway leaves out lists ended by its clock
    const at = Date.now();
    now.value = at;
    await database.insertList("never", owner, "No end", undefined, ["Bread"]);
    await database.insertList("later", owner, "Later", at + 2 * HOUR, ["Eggs"]);
    await database.insertList("done", owner, "Done", at + HOUR, ["Milk"]);
    await finish(database, "done");
    await database.insertList("ended", owner, "Ended", at, ["Tea"]);
    const chat = screen(BELLACLAW_CHAT_ID);
    push({ type: "lists" });

    const state = await until(chat.uiState, (ui) => ui.lists.length === 3);

    expect(state.lists.map((list) => list.id)).toEqual(["done", "later", "never"]);
  });

  test("a finished list without an end leaves an hour after its last change", async () => {
    const { database, owner, now, push, screen } = await signedIn();
    await database.insertList("l1", owner, "Shopping", undefined, ["Milk"]);
    await finish(database, "l1");
    const chat = screen(BELLACLAW_CHAT_ID);
    push({ type: "lists" });
    await until(chat.uiState, (ui) => ui.lists.length > 0);

    now.value = 1_000 + HOUR;

    expect((await until(chat.uiState, (ui) => ui.lists.length === 0)).lists).toEqual([]);
  });

  test("a swiped list stays away until it changes", async () => {
    const { database, owner, push, screen } = await signedIn();
    await database.insertList("l1", owner, "Shopping", undefined, ["Milk"]);
    await finish(database, "l1");
    const chat = screen(BELLACLAW_CHAT_ID);
    push({ type: "lists" });
    const finished = (await until(chat.uiState, (ui) => ui.lists.length > 0)).lists[0];

    chat.dismissList(finished ?? { id: "", name: "", endsAt: undefined, updatedAt: 0, items: [] });
    await until(chat.uiState, (ui) => ui.lists.length === 0);

    await database.db.insert(listItemsTable).values({
      id: "l1-1",
      listId: "l1",
      text: "Bread",
      done: false,
      position: 1,
      createdAt: new Date(1_001),
      updatedAt: new Date(1_001),
    });
    await database.db
      .update(listsTable)
      .set({ updatedAt: new Date(1_001) })
      .where(eq(listsTable.id, "l1"));
    push({ type: "lists" });

    expect((await until(chat.uiState, (ui) => ui.lists.length > 0)).lists[0]?.items.length).toBe(2);
  });

  test("a finished list row carries the list", async () => {
    const { bella, addRow, screen } = await signedIn();
    await addRow(bella, "assistant", "Shopping · 3/3 finished", {
      listFinished: { name: "Shopping", total: 3 },
    });
    const chat = screen(BELLACLAW_CHAT_ID);

    const state = await until(chat.uiState, (ui) => messages(ui).length === 1);

    expect(messages(state)[0]?.finishedList).toEqual({ name: "Shopping", total: 3 });
  });
});

describe("ChatResearchTest", () => {
  // a research run id about EU AI Act fines of ada's conversation key, her Bella conversation by
  // default, as the assistant stores it; startedAt and endedAt: epoch ms
  async function writeRun(
    chat: Awaited<ReturnType<typeof signedIn>>,
    id: string,
    state: EResearchState,
    times: { startedAt?: number; endedAt?: number; key?: string } = {},
  ) {
    let endedAt: TOption<Date>;

    if (times.endedAt !== undefined) {
      endedAt = new Date(times.endedAt);
    }

    await chat.database.db
      .insert(researchRunsTable)
      .values({
        id,
        ownerKey: chat.owner,
        conversationKey: times.key ?? chat.bella,
        topic: "EU AI Act fines",
        task: "Find the fines issued so far.",
        state,
        createdAt: new Date(times.startedAt ?? 1_000),
        endedAt,
      })
      .onConflictDoUpdate({ target: researchRunsTable.id, set: { state, endedAt } });
  }

  test("the stream has the run read again", async () => {
    const chat = await signedIn();
    await writeRun(chat, "r0", EResearchState.Completed, { endedAt: 61_000 });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    expect((await until(screen.uiState, (ui) => ui.research !== undefined)).research?.kind).toBe(
      "done",
    );

    await writeRun(chat, "r1", EResearchState.Running, { startedAt: 2_000 });
    chat.push({ type: "research", conversationKey: chat.bella });

    const pill = (await until(screen.uiState, (ui) => ui.research?.runId === "r1")).research;
    expect(pill?.kind === "running" && pill.phase).toEqual({ kind: "starting" });
  });

  test("the answer posted after the run ended is read on its change", async () => {
    const chat = await signedIn();
    await writeRun(chat, "r1", EResearchState.Running);
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    await until(screen.uiState, (ui) => ui.research?.kind === "running");

    await writeRun(chat, "r1", EResearchState.Completed, { endedAt: 61_000 });
    chat.push({ type: "research", conversationKey: chat.bella });
    await until(screen.uiState, (ui) => ui.research?.kind === "done");

    const answer = await chat.addRow(chat.bella, "assistant", "The fines so far");
    await chat.database.db
      .update(memoriesTable)
      .set({ researchRunId: "r1" })
      .where(eq(memoriesTable.id, answer));
    await chat.changed();

    const done = (
      await until(
        screen.uiState,
        (ui) => ui.research?.kind === "done" && ui.research.answerMessageId !== undefined,
      )
    ).research;
    expect(done?.kind === "done" && done.answerMessageId).toBe(String(answer));
  });

  test("a research event of another conversation has BellaClaw's run not read again", async () => {
    const chat = await signedIn();
    await writeRun(chat, "r1", EResearchState.Running);
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    await until(screen.uiState, (ui) => ui.research?.runId === "r1");

    await writeRun(chat, "r2", EResearchState.Running, { startedAt: 2_000 });
    chat.push({ type: "research", conversationKey: `agent:${chat.accountId}:kuk` });
    // a row after it, so the stream reached the research event by the time it shows
    await chat.addRow(chat.bella, "assistant", "Still on it");
    await chat.changed();
    await until(screen.uiState, (ui) => messages(ui).length === 1);

    expect(screen.uiState.value.research?.runId).toBe("r1");
  });

  test("a plain chat shows no research", async () => {
    const chat = await signedIn();
    await writeRun(chat, "r1", EResearchState.Running);
    const plainId = await chat.plainChat("k1");
    const bella = chat.screen(BELLACLAW_CHAT_ID);
    const plain = chat.screen(plainId);

    await until(bella.uiState, (ui) => ui.research !== undefined);

    expect(plain.uiState.value.kind).toBe("plain");
    expect(plain.uiState.value.research).toBeUndefined();
  });

  // ada's bot Cook, listed
  async function cook(chat: Awaited<ReturnType<typeof signedIn>>) {
    const key = `agent:${chat.accountId}:cook`;
    await chat.database.createAgent(key, chat.owner, "Cook");
    await chat.chats.refreshList();

    return key;
  }

  test("a bot's chat shows its own run and BellaClaw's chat not", async () => {
    const chat = await signedIn();
    const key = await cook(chat);
    await writeRun(chat, "b1", EResearchState.Running, { key });
    const bella = chat.screen(BELLACLAW_CHAT_ID);
    const bot = chat.screen(key);
    await until(bot.uiState, (ui) => ui.research?.runId === "b1");

    await writeRun(chat, "b2", EResearchState.Running, { startedAt: 2_000, key });
    chat.push({ type: "research", conversationKey: key });

    await until(bot.uiState, (ui) => ui.research?.runId === "b2");
    expect(bella.uiState.value.research).toBeUndefined();
  });

  test("the cancel in a bot's chat stops its run", async () => {
    const chat = await signedIn();
    const key = await cook(chat);
    const cancelPath = `/api/conversations/${key}/research/cancel`;
    await writeRun(chat, "b1", EResearchState.Running, { key });
    chat.pwa.gateway.assistant.researching.set(key, "b1");
    const bot = chat.screen(key);
    await until(bot.uiState, (ui) => ui.research !== undefined);

    bot.cancelResearch();

    const pill = (
      await until(
        bot.uiState,
        (ui) => ui.research?.kind === "running" && ui.research.phase.kind === "stopping",
      )
    ).research;
    expect(pill?.runId).toBe("b1");
    await waitUntil(() => chat.pwa.requests.some((request) => request.path === cancelPath));
  });

  test("the answer posted in a bot's chat is read on its change", async () => {
    const chat = await signedIn();
    const key = await cook(chat);
    await writeRun(chat, "b1", EResearchState.Completed, { endedAt: 61_000, key });
    const bot = chat.screen(key);
    await until(bot.uiState, (ui) => ui.research?.kind === "done");

    const answer = await chat.addRow(key, "assistant", "The fines so far");
    await chat.database.db
      .update(memoriesTable)
      .set({ researchRunId: "b1" })
      .where(eq(memoriesTable.id, answer));
    await chat.changed(false, key);

    const done = (
      await until(
        bot.uiState,
        (ui) => ui.research?.kind === "done" && ui.research.answerMessageId !== undefined,
      )
    ).research;
    expect(done?.kind === "done" && done.answerMessageId).toBe(String(answer));
  });

  test("a Done dismissed in a bot's chat stays dismissed when BellaClaw's is dismissed", async () => {
    const chat = await signedIn();
    const key = await cook(chat);
    await writeRun(chat, "r1", EResearchState.Completed, { endedAt: 61_000 });
    await writeRun(chat, "b1", EResearchState.Completed, { endedAt: 61_000, key });
    const bella = chat.screen(BELLACLAW_CHAT_ID);
    const bot = chat.screen(key);
    await until(bella.uiState, (ui) => ui.research !== undefined);
    await until(bot.uiState, (ui) => ui.research !== undefined);

    bot.dismissResearch("b1");
    await until(bot.uiState, (ui) => ui.research === undefined);
    bella.dismissResearch("r1");
    await until(bella.uiState, (ui) => ui.research === undefined);

    expect(chat.research.research(chat.chats.conversationKey(key)).value.isDismissed).toBe(true);
  });

  test("the card opens for its run only", async () => {
    const chat = await signedIn();
    await writeRun(chat, "r1", EResearchState.Running);
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    await until(screen.uiState, (ui) => ui.research !== undefined);

    screen.toggleResearch();
    await until(screen.uiState, (ui) => ui.isResearchOpen);

    await writeRun(chat, "r2", EResearchState.Running, { startedAt: 2_000 });
    chat.push({ type: "research", conversationKey: chat.bella });
    expect((await until(screen.uiState, (ui) => ui.research?.runId === "r2")).isResearchOpen).toBe(
      false,
    );
  });
});

describe("ChatRemindersTest", () => {
  // a nagging reminder of ada's titled title, as the scheduler stores it once it fired at
  // firstFiredAt (epoch ms), delivering to key, her Bella conversation by default; answers its id
  async function writeReminder(
    chat: Awaited<ReturnType<typeof signedIn>>,
    title: string,
    fields: { key?: string; snoozed?: boolean; firstFiredAt?: number; nextRunAt?: number } = {},
  ) {
    const [row] = await chat.database.db
      .insert(cronEngineJobsTable)
      .values({
        name: title,
        scope: chat.owner,
        createdBy: chat.owner,
        type: ECronJobType.OneTime,
        contentKind: "text",
        contentBody: title,
        nextRunAt: new Date(fields.nextRunAt ?? 7_200_000),
        createdAt: new Date(1_000),
        status: ECronJobStatus.Active,
        nagEveryMinutes: 120,
        title,
        firstFiredAt: new Date(fields.firstFiredAt ?? 2_000),
        snoozed: fields.snoozed ?? false,
        targetConversationKey: fields.key,
      })
      .returning({ id: cronEngineJobsTable.id });

    return row?.id ?? 0;
  }

  // the reminder id stopped, as a done or a cancel leaves it
  async function stop(chat: Awaited<ReturnType<typeof signedIn>>, id: number) {
    await chat.database.db
      .update(cronEngineJobsTable)
      .set({ status: ECronJobStatus.Completed })
      .where(eq(cronEngineJobsTable.id, id));
  }

  test("the card shows the chat's due reminders by first fire", async () => {
    const chat = await signedIn();
    const agent = `agent:${chat.accountId}:kuk`;
    await chat.database.createAgent(agent, chat.owner, "Kuk");
    await writeReminder(chat, "Return the library books", { firstFiredAt: 4_000 });
    await writeReminder(chat, "Water the plants", { key: agent, firstFiredAt: 1_000 });
    await writeReminder(chat, "Pay the electricity bill", { snoozed: true, firstFiredAt: 1_500 });
    await writeReminder(chat, "Confirm your interview", { firstFiredAt: 2_000 });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });

    const state = await until(screen.uiState, (ui) => ui.reminders.length === 2);

    expect(state.reminders.map((reminder) => reminder.title)).toEqual([
      "Confirm your interview",
      "Return the library books",
    ]);
  });

  test("a snoozed reminder is a row at the end of the chat", async () => {
    const chat = await signedIn();
    await chat.addRow(chat.bella, "assistant", "Reply to the interview email by noon.");
    await writeReminder(chat, "Confirm your interview", { snoozed: true, nextRunAt: 3_600_000 });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });

    const state = await until(screen.uiState, (ui) => ui.rows[0]?.kind === "snoozed");

    const row = state.rows[0];
    expect(row?.kind === "snoozed" && row.reminder.title).toBe("Confirm your interview");
    expect(row?.kind === "snoozed" && row.reminder.nextRunAt).toBe(3_600_000);
    expect(state.reminders).toEqual([]);
  });

  test("an action on a reminder no longer due reads them again", async () => {
    const chat = await signedIn();
    const old = await writeReminder(chat, "Confirm your interview");
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });
    await until(screen.uiState, (ui) => ui.reminders.length === 1);
    await stop(chat, old);
    const replaced = await writeReminder(chat, "Confirm your interview by noon");

    screen.snoozeReminder(old);

    const state = await until(screen.uiState, (ui) => ui.reminders[0]?.id === replaced);
    expect(state.reminders.map((reminder) => reminder.id)).toEqual([replaced]);
    expect(
      chat.pwa.requests.some((request) => request.path === `/api/reminders/${old}/snooze`),
    ).toBe(true);
  });

  test("the stream has the reminders read again", async () => {
    const chat = await signedIn();
    await writeReminder(chat, "Confirm your interview", { firstFiredAt: 2_000 });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });
    await until(screen.uiState, (ui) => ui.reminders.length === 1);

    await writeReminder(chat, "Pay the electricity bill", { firstFiredAt: 3_000 });
    chat.push({ type: "reminders" });

    expect((await until(screen.uiState, (ui) => ui.reminders.length === 2)).reminders.length).toBe(
      2,
    );
  });

  test("the stack stays open after an action and closes with one left", async () => {
    const chat = await signedIn();
    const first = await writeReminder(chat, "Confirm your interview", { firstFiredAt: 2_000 });
    const second = await writeReminder(chat, "Pay the electricity bill", { firstFiredAt: 3_000 });
    await writeReminder(chat, "Return the library books", { firstFiredAt: 4_000 });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });
    await until(screen.uiState, (ui) => ui.reminders.length === 3);
    chat.pwa.gateway.assistant.dueReminders.add(first);
    chat.pwa.gateway.assistant.dueReminders.add(second);

    screen.toggleReminders();
    expect((await until(screen.uiState, (ui) => ui.isRemindersOpen)).isRemindersOpen).toBe(true);

    await chat.database.db
      .update(cronEngineJobsTable)
      .set({ snoozed: true })
      .where(eq(cronEngineJobsTable.id, second));
    screen.snoozeReminder(second);
    expect((await until(screen.uiState, (ui) => ui.reminders.length === 2)).isRemindersOpen).toBe(
      true,
    );

    await stop(chat, first);
    screen.markReminderDone(first);
    expect((await until(screen.uiState, (ui) => ui.reminders.length === 1)).isRemindersOpen).toBe(
      false,
    );
    expect(
      chat.pwa.requests.some((request) => request.path === `/api/reminders/${first}/done`),
    ).toBe(true);

    await writeReminder(chat, "Water the plants", { firstFiredAt: 5_000 });
    await writeReminder(chat, "Call the dentist", { firstFiredAt: 6_000 });
    chat.push({ type: "reminders" });
    expect((await until(screen.uiState, (ui) => ui.reminders.length === 3)).isRemindersOpen).toBe(
      false,
    );
  });

  test("a send is followed past a snoozed row", async () => {
    const chat = await signedIn();
    await writeReminder(chat, "Confirm your interview", { snoozed: true });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });
    await until(screen.uiState, (ui) => ui.rows[0]?.kind === "snoozed" && ui.isStreamOpen);

    screen.onDraftChange("Replied to the email");
    screen.send();

    const state = await until(screen.uiState, (ui) =>
      messages(ui).some((message) => message.sendState === ESendState.Pending),
    );
    expect(state.rows[0]?.kind).toBe("snoozed");
    expect(pendingSendKey(state.rows)).toBe(state.rows.find((row) => row.kind === "item")?.key);
  });

  test("a done receipt row carries its title", async () => {
    const chat = await signedIn();
    await chat.addRow(chat.bella, "assistant", "Confirm your interview · done", {
      reminderDone: { title: "Confirm your interview" },
    });
    const screen = chat.screen(BELLACLAW_CHAT_ID);
    chat.push({ type: "reminders" });

    const state = await until(screen.uiState, (ui) => messages(ui).length === 1);

    expect(messages(state)[0]?.doneReminder).toBe("Confirm your interview");
  });
});

describe("NewChatTest", () => {
  test("New chat opens ready to send with no request, and keeps its pick until it sends", async () => {
    const test = await signedIn();
    const key = `plain:${test.accountId}:a`;
    let creates = 0;
    test.pwa.gateway.assistant.internalApi.createConversation = async () => {
      creates += 1;
      await test.database.createPlain(key, test.owner);

      return { data: { conversationKey: key, createdAt: 1_000 } };
    };
    const chat = test.screen(newChatId());

    const opened = await until(chat.uiState, (ui) => ui.isReadyToSend && ui.isStreamOpen);
    expect(opened.kind).toBe("plain");
    expect(opened.title).toBeUndefined();
    await openedPicker(chat);
    chat.onPickerModel("opencode-go", "glm-5");
    await until(chat.uiState, (ui) => ui.picker?.selection?.model === "glm-5");
    chat.dismissModelPicker();
    chat.onDraftChange("Half a thought");
    await until(chat.uiState, (ui) => ui.canSend);
    expect(creates).toBe(0);
    chat.send();

    expect((await test.sent(1)).model).toEqual({
      provider: "opencode-go",
      model: "glm-5",
      effort: "low",
    });
    expect(creates).toBe(1);
  });

  test("only New chat opens as new, and an existing chat never does, even while its history loads", async () => {
    const test = await signedIn();
    const chatId = await test.plainChat("k1");
    await test.addRow(chatId, "user", "Hi");

    const existing = test.screen(chatId);
    const loading: boolean[] = [];
    const stop = existing.uiState.subscribe(() => {
      if (messages(existing.uiState.value).length === 0) {
        loading.push(existing.uiState.value.isNewChat);
      }
    });
    loading.push(existing.uiState.value.isNewChat);
    await until(existing.uiState, (ui) => messages(ui).length === 1);
    stop();
    expect(loading).not.toContain(true);
    expect(test.screen(newChatId()).uiState.value.isNewChat).toBe(true);
  });

  test("the first send shows at once, creates the chat, then sends, and the screen and the drawer then have that chat", async () => {
    const test = await signedIn();
    const key = `plain:${test.accountId}:a`;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    cleanups.push(release);
    test.pwa.gateway.assistant.internalApi.createConversation = async () => {
      await held;
      await test.database.createPlain(key, test.owner);

      return { data: { conversationKey: key, createdAt: 1_000 } };
    };
    const home = new HomeState(test.chats);
    const chat = test.screen(newChatId());
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.isStreamOpen);

    chat.onDraftChange("Hello");
    chat.send();

    const sending = await until(
      chat.uiState,
      (ui) => messages(ui)[0]?.sendState === ESendState.Pending,
    );
    expect(sending.draft).toBe("");
    expect(test.pwa.gateway.assistant.sends.length).toBe(0);
    release();
    const body = await test.sent(1);
    expect(body.text).toBe("Hello");
    await until(chat.uiState, (ui) => messages(ui)[0]?.sendState === ESendState.Stored);
    await until(home.uiState, (ui) => ui.chats.map((summary) => summary.id).includes(key));

    await test.addRow(key, "user", "Hello", { clientMessageId: body.clientMessageId });
    await test.addRow(key, "assistant", "Hi there");
    await test.changed(false, key);
    await until(
      chat.uiState,
      (ui) =>
        JSON.stringify(messages(ui).map((message) => message.text)) === '["Hi there","Hello"]',
    );
  });

  test("a failed create shows the message as not sent, and a retry creates the chat and sends it", async () => {
    const test = await signedIn();
    const key = `plain:${test.accountId}:a`;
    let isFailing = true;
    test.pwa.gateway.assistant.internalApi.createConversation = async () => {
      if (isFailing) {
        return { error: "Internal error", status: 502 };
      }

      await test.database.createPlain(key, test.owner);

      return { data: { conversationKey: key, createdAt: 1_000 } };
    };
    const chat = test.screen(newChatId());
    await until(chat.uiState, (ui) => ui.isReadyToSend && ui.isStreamOpen);

    chat.onDraftChange("Hello");
    chat.send();

    const failed = await until(
      chat.uiState,
      (ui) => messages(ui)[0]?.sendState === ESendState.Failed,
    );
    const message = messages(failed)[0];
    expect(test.pwa.gateway.assistant.sends.length).toBe(0);
    isFailing = false;
    chat.retry(message?.id ?? "");

    expect((await test.sent(1)).clientMessageId).toBe(message?.id ?? "");
    await until(chat.uiState, (ui) => messages(ui)[0]?.sendState === ESendState.Stored);
  });
});
