import { afterEach, describe, expect, test } from "bun:test";
import { appMediaTable, listItemsTable, listsTable, memoriesTable } from "@bellaclaw/database";
import type { TGatewayStreamEvent } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { createAssistantDatabase, registerApp } from "../../../test-utils";
import type { TState } from "../../data/State";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import { EAuthor, ECommandState, ECommandTone } from "../../model/Message";
import { createPwaTest, PASSWORD } from "../../test-utils";
import { chatRows, type TActivityRow } from "./ChatRows";
import { ChatState, type TChatUiState } from "./ChatState";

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

// The PWA signed in as ada, the page visible, with the gateway following the assistant's stream;
// retryMs: the first retry of a failed read
async function signedIn(options: { foreground?: boolean; retryMs?: number } = {}) {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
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
      attachments?: unknown;
    } = {},
  ) {
    const row = await database.insertRow(chatId, author, "message", text);
    const set: Record<string, string> = {};

    for (const [column, value] of Object.entries(columns)) {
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

  // bella's transcript changed; rewrite: rows were removed or replaced
  async function changed(rewrite = false) {
    revision += 1;
    let rewriteRevision = 0;

    if (rewrite) {
      rewriteRevision = revision;
    }

    await database.setRevision(bella, owner, revision, rewriteRevision);
    push({ type: "changed", conversationKey: bella, revision, rewriteRevision });
  }

  function screen(chatId: string) {
    const state = new ChatState({ chats: app.chats, lists: app.lists, chatId });
    cleanups.push(state.open());

    return state;
  }

  return { pwa, ...app, database, accountId, owner, bella, addRow, push, changed, screen };
}

const STEP = {
  tool: "web-search",
  label: "Web search",
  detail: "OVH invoice terms",
  startedAt: 61_000,
};

describe("ChatViewModelTest", () => {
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
      { mediaId: "m1", mimeType: "image/jpeg" },
      { mediaId: undefined, mimeType: "image/jpeg" },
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

  test("a reply's live card shows its steps as they run and end, and stays the same card above the reply", async () => {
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

    // typing ends before the reply lands; the card waits for it, then shows above it under the same key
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
      `message-${messages(replied)[0]?.id}`,
      typing?.key ?? "",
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
    const chat = new ChatState({ chats: app.chats, lists: app.lists, chatId });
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

  test("day rows get distinct keys when one date heads two sections", () => {
    const now = new Date(2026, 10, 19, 12).getTime();
    const earlier = now - 2 * 86_400_000;
    const message = (id: string, sentAt: number) => ({
      id,
      chatId: "chat",
      author: EAuthor.User,
      text: id,
      sentAt,
      images: [],
      steps: [],
      scheduled: false,
      finishedList: undefined,
      command: undefined,
      clientMessageId: undefined,
    });

    const days = chatRows([message("a", now), message("b", earlier), message("c", now)])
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
