import { expect, test } from "bun:test";
import { listHistory, memoriesTable } from "@bellaclaw/database";
import { fauxAssistantMessage, fauxToolCall, type Message } from "@earendil-works/pi-ai";
import { and, asc, desc, eq } from "drizzle-orm";
import { ERole } from "../ai/types";
import { DatabaseConnector } from "../database";
import { Memory } from "../memory";
import { EMessagePlatform } from "../messaging/types";
import { ConversationStore } from ".";
import { attachmentBlock, type TConversation } from "./types";

async function transcriptMessages(chatId: string) {
  const rows = await DatabaseConnector.instance.database
    .select()
    .from(memoriesTable)
    .where(and(eq(memoriesTable.chatId, chatId), eq(memoriesTable.kind, "message")))
    .orderBy(desc(memoriesTable.id));
  return rows.map((row) => row.message);
}

test("replays native messages after restart; compaction preserves fact source history", async () => {
  const chatId = "conversation-restart";
  const store = new ConversationStore();
  const source = await store.saveUserMessage(
    DatabaseConnector.instance.database,
    chatId,
    EMessagePlatform.Signal,
    ERole.User,
    "Check calendar",
    new Date(),
    undefined,
    [],
  );
  const call = fauxAssistantMessage(fauxToolCall("calendar", {}, { id: "calendar-1" }));
  call.content.push({
    type: "thinking",
    thinking: "",
    thinkingSignature: "opaque-provider-signature",
  });
  const messages: Message[] = [
    { role: "user", content: "Check calendar", timestamp: source.createdAt.getTime() },
    call,
    {
      role: "toolResult",
      toolName: "calendar",
      toolCallId: "calendar-1",
      content: [{ type: "text", text: "Free" }],
      timestamp: 2,
      isError: false,
    },
    fauxAssistantMessage("Free"),
  ];
  const persisted = await store.saveTurn(
    DatabaseConnector.instance.database,
    chatId,
    EMessagePlatform.Signal,
    messages,
    source.id,
    undefined,
    [],
    new Map(),
  );
  expect((await new ConversationStore().load(chatId))?.entries).toEqual(persisted.entries);
  expect(persisted.entries.map((entry) => entry.message)).toEqual(messages);
  expect(new Set(persisted.entries.map((entry) => entry.id)).size).toBe(4);
  await store.saveSummary(chatId, {
    summary: "Calendar was free",
    summaryTimestamp: 3,
    entries: [],
    summarizedThroughId: persisted.entries.at(-1)?.id ?? 0,
  });
  expect((await store.load(chatId))?.entries).toEqual([]);
  expect(await transcriptMessages(chatId)).toEqual(["Free", "Check calendar"]);
  expect(
    (await Memory.instance.loadLiveFactWindow(chatId)).messages.map((row) => row.author),
  ).toEqual([ERole.User, ERole.Assistant]);
});

test("appends later turns, skips rows without replay and reloads the retained tail", async () => {
  const store = new ConversationStore();
  const chatId = "summary-cutoff";
  await store.saveUserMessage(
    DatabaseConnector.instance.database,
    chatId,
    EMessagePlatform.Signal,
    ERole.User,
    "failed turn",
    new Date(),
    undefined,
    [],
  );
  expect(await store.load(chatId)).toBeUndefined();
  let state: TConversation | undefined;
  for (const text of ["first", "second", "third"]) {
    const source = await store.saveUserMessage(
      DatabaseConnector.instance.database,
      chatId,
      EMessagePlatform.Signal,
      ERole.User,
      text,
      new Date(),
      undefined,
      [],
    );
    let history: Message[] = [];
    if (state !== undefined) {
      history = state.entries.map((entry) => entry.message);
    }
    state = await store.saveTurn(
      DatabaseConnector.instance.database,
      chatId,
      EMessagePlatform.Signal,
      [
        ...history,
        { role: "user", content: text, timestamp: source.createdAt.getTime() },
        fauxAssistantMessage(`reply ${text}`),
      ],
      source.id,
      state,
      [],
      new Map(),
    );
  }
  if (state === undefined) {
    throw new Error("Expected persisted turns");
  }
  expect(state.entries).toHaveLength(6);
  const persisted = state;
  expect((await store.load(chatId))?.entries).toEqual(persisted.entries);
  await store.saveSummary(chatId, {
    ...persisted,
    summary: "First exchange summarized",
    summaryTimestamp: Date.now(),
    entries: persisted.entries.slice(2),
    summarizedThroughId: persisted.entries[1]?.id ?? 0,
  });
  const summaryState = {
    ...persisted,
    summary: "Two exchanges summarized",
    summaryTimestamp: Date.now(),
    entries: persisted.entries.slice(4),
    summarizedThroughId: persisted.entries[3]?.id ?? 0,
  };
  await store.saveSummary(chatId, summaryState);
  expect(await new ConversationStore().load(chatId)).toEqual(summaryState);
});

test("a missing user row fails the turn", async () => {
  const chatId = "missing-source";
  const store = new ConversationStore();
  await expect(
    store.saveTurn(
      DatabaseConnector.instance.database,
      chatId,
      EMessagePlatform.Signal,
      [{ role: "user", content: "missing", timestamp: 2 }, fauxAssistantMessage("answer")],
      999999,
      undefined,
      [],
      new Map(),
    ),
  ).rejects.toThrow("missing");
  expect(await store.load(chatId)).toBeUndefined();
});

test("a message the turn took in while it ran is stored as a user row where the model read it", async () => {
  const chatId = "conversation-steered";
  const store = new ConversationStore();
  const db = DatabaseConnector.instance.database;
  const source = await store.saveUserMessage(
    db,
    chatId,
    EMessagePlatform.Signal,
    ERole.User,
    "Check calendar",
    new Date(1_000),
    undefined,
    [],
  );
  const ref = {
    id: "app-media-1",
    mimeType: "image/png",
    channel: EMessagePlatform.App,
    sourceAddress: "acct-1",
  };
  const steered: Message = {
    role: "user",
    content: [{ type: "text", text: "And Friday?" }, attachmentBlock(ref)],
    timestamp: 3_000,
  };
  const messages: Message[] = [
    { role: "user", content: "Check calendar", timestamp: 1_000 },
    fauxAssistantMessage(fauxToolCall("calendar", {}, { id: "calendar-1" })),
    {
      role: "toolResult",
      toolName: "calendar",
      toolCallId: "calendar-1",
      content: [{ type: "text", text: "Free" }],
      timestamp: 2_000,
      isError: false,
    },
    steered,
    fauxAssistantMessage("Free today and Friday"),
  ];

  await store.saveTurn(
    db,
    chatId,
    EMessagePlatform.Signal,
    messages,
    source.id,
    undefined,
    [],
    new Map([
      [
        3,
        {
          channel: EMessagePlatform.App,
          text: "And Friday? [Image]",
          createdAt: new Date(3_000),
          clientMessageId: "client-2",
          attachments: [ref],
        },
      ],
    ]),
  );

  const rows = await db
    .select()
    .from(memoriesTable)
    .where(eq(memoriesTable.chatId, chatId))
    .orderBy(asc(memoriesTable.id));
  expect(rows.map((row) => [row.author, row.kind, row.channel])).toEqual([
    ["user", "message", EMessagePlatform.Signal],
    ["assistant", "tool", EMessagePlatform.Signal],
    ["toolResult", "tool", EMessagePlatform.Signal],
    ["user", "message", EMessagePlatform.App],
    ["assistant", "message", EMessagePlatform.Signal],
  ]);
  expect(rows[3]).toMatchObject({
    message: "And Friday? [Image]",
    createdAt: new Date(3_000),
    clientMessageId: "client-2",
    attachments: JSON.stringify([ref]),
    modelMessage: JSON.stringify(steered),
  });
  expect((await store.load(chatId))?.entries.map((entry) => entry.message)).toEqual(messages);
});

test("a scheduled delivery replays after a scheduler notice the model cannot merge into its reply", async () => {
  const chatId = "conversation-delivery";
  const store = new ConversationStore();
  const deliveredAt = Date.UTC(2026, 10, 10, 16, 6);
  await store.saveDeliveredMessage(
    DatabaseConnector.instance.database,
    chatId,
    EMessagePlatform.Signal,
    "Check the oven.",
    "[CRON REMINDER oven]: Check the oven.",
    'Scheduler notice, not from the user: reminder "oven" fired at 2026-11-10T16:06:00.000Z.',
    deliveredAt,
    undefined,
  );

  const roles = (await store.load(chatId))?.entries.map((entry) => entry.message.role);
  expect(roles).toEqual(["user", "assistant"]);
  expect(JSON.stringify((await store.load(chatId))?.entries[0]?.message)).toContain(
    "2026-11-10T16:06:00.000Z",
  );
  expect(JSON.stringify((await store.load(chatId))?.entries[1]?.message)).toContain(
    "[CRON REMINDER oven]: Check the oven.",
  );
  expect(await transcriptMessages(chatId)).toEqual(["Check the oven."]);
});

test("history marks scheduled deliveries, not the restart notice", async () => {
  const chatId = "conversation-scheduled-history";
  const store = new ConversationStore();
  const database = DatabaseConnector.instance.database;
  await store.saveDeliveredMessage(
    database,
    chatId,
    EMessagePlatform.App,
    "Check the oven.",
    "[CRON REMINDER oven]: Check the oven.",
    "Scheduler notice, not from the user: reminder fired.",
    Date.now(),
    undefined,
  );
  await store.saveDeliveredMessage(
    database,
    chatId,
    EMessagePlatform.App,
    "**Weather**\n3°C",
    "[CRON TASK weather]: **Weather**\n3°C",
    "Scheduler notice, not from the user: task ran.",
    Date.now(),
    undefined,
  );
  await store.saveDeliveredMessage(
    database,
    chatId,
    EMessagePlatform.App,
    "I was restarted while answering.",
    "I was restarted while answering.",
    "System notice, not from the user: restart.",
    Date.now(),
    undefined,
  );

  const history = await listHistory(database, chatId, undefined, 50);
  expect(history.map((row) => [row.text, row.scheduled])).toEqual([
    ["Check the oven.", true],
    ["**Weather**\n3°C", true],
    ["I was restarted while answering.", false],
  ]);
});

test("after three kept compactions, saveSummary returns the images of the dropped range", async () => {
  const chatId = "conversation-image-cleanup";
  const store = new ConversationStore();
  const db = DatabaseConnector.instance.database;
  const ids: number[] = [];
  for (const name of ["a", "b", "c", "d"]) {
    const ref = {
      id: name,
      mimeType: "image/png",
      channel: EMessagePlatform.Signal,
      sourceAddress: "+100",
    };
    const row = await store.saveUserMessage(
      db,
      chatId,
      EMessagePlatform.Signal,
      ERole.User,
      "[Image]",
      new Date(),
      undefined,
      [ref],
    );
    await store.saveTurn(
      db,
      chatId,
      EMessagePlatform.Signal,
      [{ role: "user", content: [attachmentBlock(ref)], timestamp: 1 }],
      row.id,
      undefined,
      [],
      new Map(),
    );
    ids.push(row.id);
  }
  const summarize = (summarizedThroughId: number) =>
    store.saveSummary(chatId, {
      summary: "s",
      summaryTimestamp: 1,
      summarizedThroughId,
      entries: [],
    });

  expect(await summarize(ids[0] ?? 0)).toEqual([]);
  expect(await summarize(ids[1] ?? 0)).toEqual([]);
  // boundaries [a, b, c]: nothing was dropped yet, so everything through a goes
  expect((await summarize(ids[2] ?? 0)).map((ref) => ref.id)).toEqual(["a"]);
  // boundaries [b, c, d]: a was dropped, so (a, b] goes
  expect((await summarize(ids[3] ?? 0)).map((ref) => ref.id)).toEqual(["b"]);
});

test("a command's display stores its run on the reply row and, without rows, on the request row; history returns both", async () => {
  const chatId = "conversation-command-run";
  const database = DatabaseConnector.instance.database;
  const rows = [{ title: "notes", status: { label: "active", tone: "good" as const } }];
  await new ConversationStore().saveDisplayMessage(
    database,
    chatId,
    EMessagePlatform.App,
    {
      text: "- notes (mcp, active)",
      request: { text: "!connector list", receivedAt: Date.now(), clientMessageId: "client-1" },
      command: { runId: "run-1", name: "connector", state: "done", outcome: "1 connectors", rows },
    },
    Date.now(),
  );

  const history = await listHistory(database, chatId, undefined, 50);
  expect(history.map((row) => [row.author, row.text, row.clientMessageId, row.command])).toEqual([
    [
      "user",
      "!connector list",
      "client-1",
      { runId: "run-1", name: "connector", state: "done", outcome: "1 connectors" },
    ],
    [
      "assistant",
      "- notes (mcp, active)",
      undefined,
      { runId: "run-1", name: "connector", state: "done", outcome: "1 connectors", rows },
    ],
  ]);
});
