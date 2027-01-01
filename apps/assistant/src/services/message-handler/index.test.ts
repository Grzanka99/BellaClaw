import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { TBehaviorTraceContext } from "@bellaclaw/behavior-logs";
import {
  EEventType,
  eventDeliveriesTable,
  eventsTable,
  listHistory,
  memoriesTable,
  type THistoryStep,
  type TSelectMemory,
} from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import type { Message } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getCurrentSystemPrompt,
  getCurrentTools,
  type Model,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { convertResponsesMessages } from "@earendil-works/pi-ai/api/openai-responses-shared";
import { and, asc, eq } from "drizzle-orm";
import { AgentHarness } from "../ai/agent-harness";
import type { TSteeredMessage } from "../ai/agent-harness/steering";
import { setupAiAuth } from "../ai/auth";
import { aiCredentials, aiModels } from "../ai/providers/registry";
import { searchMemory } from "../ai/tools/search-memory";
import { EAiProvider, ERole } from "../ai/types";
import { Commands } from "../commands";
import { ConversationStore } from "../conversation";
import type { TConversation, TSteeredRow } from "../conversation/types";
import { DatabaseConnector, type TDatabaseHandle } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EmbeddingClient } from "../embedding";
import { EventBus } from "../events";
import { testEventRequester, testMessageOrigin } from "../events/test-utils";
import { Memory } from "../memory";
import { FactDistiller } from "../memory/distill";
import { MessagingAdapter } from "../messaging";
import { EMessagePlatform, type TAttachmentRef } from "../messaging/types";
import { ResearchService } from "../research";
import { SettingsService } from "../settings";
import { DefaultConfigRecord, EConfigKey } from "../settings/schema";
import { MessageHandler } from ".";

const TEST_TRACE: TBehaviorTraceContext = {
  turnId: "test",
  chatId: undefined,
  platform: undefined,
};

type THandlerInternals = {
  ai: {
    runMain: ReturnType<typeof mock>;
    compactConversation: ReturnType<typeof mock>;
  };
  conversations: ReturnType<typeof mockConversationStore>;
};

type TDistillerInternals = {
  processWindow: ReturnType<typeof mock>;
};

type TMemoryStub = {
  loadLiveFactWindow: ReturnType<typeof mock>;
  commitLiveFactWindow: ReturnType<typeof mock>;
};

function reset() {
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(MessageHandler, { _instance: undefined });
  Object.assign(Commands, { _instance: undefined });
  Object.assign(MessagingAdapter, { _instance: undefined });
  (SettingsService as unknown as { _instance: unknown })._instance = undefined;
  (FactDistiller as unknown as { _instance: unknown })._instance = undefined;
}

// Fact drains run in the FactDistiller singleton; point it at a memory stub.
function wireFactDistiller(memory: TMemoryStub) {
  const distiller = FactDistiller.instance as unknown as TDistillerInternals & {
    memory: TMemoryStub;
  };
  distiller.memory = memory;
  distiller.processWindow = mock(async () => undefined);
  return distiller;
}

function emptyWindow(chatId: string, lastProcessedMessageId = 0) {
  return {
    state: {
      chatId,
      lastProcessedMessageId,
      updatedAt: undefined,
    },
    context: [],
    messages: [],
  };
}

function populatedWindow(chatId: string, id: number) {
  return {
    state: {
      chatId,
      lastProcessedMessageId: id - 1,
      updatedAt: undefined,
    },
    context: [],
    messages: [
      {
        id,
        chatId,
        author: ERole.User,
        message: `Invented fact ${id}`,
        modelMessage: null,
        kind: "message",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ],
  };
}

function mockConversationStore() {
  let state: TConversation | undefined;
  return {
    load: mock(async () => structuredClone(state)),
    saveUserMessage: mock(
      async (
        _db: TDatabaseHandle,
        chatId: string,
        channel: EMessagePlatform,
        author: ERole,
        message: string,
        createdAt: Date,
        clientMessageId: TOption<string>,
        _attachments: TAttachmentRef[],
      ): Promise<TSelectMemory> => ({
        id: 100,
        chatId,
        channel,
        author,
        message,
        modelMessage: null,
        kind: "message",
        createdAt,
        clientMessageId: clientMessageId ?? null,
        attachments: null,
        steps: null,
        listFinished: null,
        reminderDone: null,
        command: null,
        researchRunId: null,
      }),
    ),
    raiseRevision: mock(async () => 1),
    saveTurn: mock(
      async (
        _db: TDatabaseHandle,
        _chatId: string,
        _channel: EMessagePlatform,
        messages: Message[],
        _userId?: number,
        previous?: TConversation,
        _steps?: THistoryStep[],
        _steered?: Map<number, TSteeredRow>,
      ) => {
        state = structuredClone({
          summary: "",
          summaryTimestamp: 0,
          summarizedThroughId: 0,
          ...previous,
          entries: messages.map((message, index) => ({ id: index + 1, message })),
        });
        return state;
      },
    ),
    saveSummary: mock(async (_chatId: string, next: TConversation) => {
      state = structuredClone(next);
      return [];
    }),
  };
}

function finalResponse(text: string) {
  return {
    text,
    iterations: 1,
    toolCallCount: 0,
    stopReason: "completed",
    messages: [],
    steered: [],
  };
}

// the conversation and memory consumers on a fresh bus
async function setupHandler(chatId: string, response = "Final answer") {
  const settings = structuredClone(DefaultConfigRecord);
  (SettingsService as unknown as { _instance: unknown })._instance = {
    getAll: mock(async () => settings),
  };
  const handler = MessageHandler.instance;
  const internals = handler as unknown as THandlerInternals;
  internals.conversations = mockConversationStore();
  const memory: TMemoryStub = {
    loadLiveFactWindow: mock(async () => emptyWindow(chatId)),
    commitLiveFactWindow: mock(async () => ({ committed: true, facts: [] })),
  };
  const distiller = wireFactDistiller(memory);
  internals.ai = {
    compactConversation: mock(async () => undefined),
    runMain: mock(async () => finalResponse(response)),
  };
  handler.setup();
  FactDistiller.instance.setup();
  setupAiAuth();
  await EventBus.instance.start();
  return { handler, internals, settings, memory, distiller };
}

function requestTurn(
  chatId: string,
  content: string,
  receivedAt = Date.now(),
  overrides: { channel?: EMessagePlatform; replyAddress?: string; clientMessageId?: string } = {},
) {
  return EventBus.instance.publish({
    type: EEventType.TurnRequested,
    source: "test",
    key: chatId,
    trace: { ...TEST_TRACE, chatId },
    payload: {
      ...testMessageOrigin(chatId, EMessagePlatform.Discord),
      content,
      attachments: [],
      receivedAt,
      ...overrides,
    },
    causationId: undefined,
    dedupeKey: undefined,
  });
}

async function turn(chatId: string, content: string, receivedAt = Date.now()) {
  await requestTurn(chatId, content, receivedAt);
  await EventBus.instance.idle();
}

async function payloadsOf(type: EEventType) {
  const rows = await DatabaseConnector.instance.database
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, type))
    .orderBy(asc(eventsTable.seq));
  return rows.map((row) => row.payload);
}

async function deliveryStatus(type: EEventType, consumer: string) {
  const rows = await DatabaseConnector.instance.database
    .select({ status: eventDeliveriesTable.status })
    .from(eventDeliveriesTable)
    .innerJoin(eventsTable, eq(eventsTable.seq, eventDeliveriesTable.eventSeq))
    .where(and(eq(eventsTable.type, type), eq(eventDeliveriesTable.consumer, consumer)))
    .orderBy(asc(eventsTable.seq));
  return rows.map((row) => row.status);
}

async function flushAsyncWork() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitFor(condition: () => boolean | Promise<boolean>) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await condition()) {
      return;
    }

    await Bun.sleep(1);
  }

  throw new Error("Condition was not met");
}

function waitForCall(mockFunction: ReturnType<typeof mock>, count: number) {
  return waitFor(() => mockFunction.mock.calls.length >= count);
}

// the first run stays open until released and, like the harness, gets the messages offered to it;
// take: whether the agent took them in before it ended. Later runs answer at once
function holdFirstRun(internals: THandlerInternals, take: boolean) {
  const release = Promise.withResolvers<void>();
  const delivered: TSteeredMessage[] = [];
  internals.ai.runMain = mock(async (args: Parameters<AgentHarness["runMain"]>[0]) => {
    if (internals.ai.runMain.mock.calls.length > 1) {
      return finalResponse(`Reply to ${args.prompt}`);
    }

    await args.steering?.attach(async (message) => {
      delivered.push(message);
    });
    await release.promise;
    args.steering?.close();

    if (!take) {
      return finalResponse(`Reply to ${args.prompt}`);
    }

    const messages: Message[] = [
      { role: "user", content: args.prompt, timestamp: Date.now() },
      ...delivered.map(
        (message): Message => ({
          role: "user",
          content: [{ type: "text", text: message.text }],
          timestamp: message.timestamp,
        }),
      ),
      fauxAssistantMessage("Both answered"),
    ];
    return {
      ...finalResponse("Both answered"),
      messages,
      steered: delivered.map((message, index) => ({
        index: index + 1,
        requestId: message.requestId,
      })),
    };
  });
  return { release, delivered };
}

beforeEach(async () => {
  reset();
  await resetEventTables();
});

afterEach(async () => {
  await EventBus.instance.stop();
  reset();
});

describe("MessageHandler", () => {
  test("preserves arrival timestamps while queued compaction crosses local midnight", async () => {
    const chatId = "discord:midnight-arrival";
    const { internals, settings } = await setupHandler(chatId);
    settings[EConfigKey.AiInstructionsTimezone] = "Europe/Warsaw";
    const store = ConversationStore.instance;
    internals.conversations.saveUserMessage = mock(
      (...args: Parameters<typeof store.saveUserMessage>) => store.saveUserMessage(...args),
    );
    await internals.conversations.saveTurn(
      DatabaseConnector.instance.database,
      chatId,
      EMessagePlatform.Discord,
      [],
    );
    const firstArrival = new Date("2026-07-24T21:59:50.000Z");
    const secondArrival = new Date("2026-07-24T21:59:55.000Z");
    const processingTime = new Date("2026-07-24T22:00:10.000Z");
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let firstCompaction = true;
    internals.ai.compactConversation = mock(async () => {
      if (firstCompaction) {
        firstCompaction = false;
        await gate;
      }
      return undefined;
    });

    setSystemTime(firstArrival);
    try {
      await requestTurn(chatId, "What is on my calendar tomorrow?", firstArrival.getTime());
      await waitForCall(internals.ai.compactConversation, 1);
      await requestTurn(chatId, "And tomorrow evening?", secondArrival.getTime());
      setSystemTime(processingTime);
      release();
      await EventBus.instance.idle();

      expect(internals.ai.runMain.mock.calls[0]?.[0].currentTimeContext).toContain(
        "UTC: 2026-07-24T21:59:50.000Z",
      );
      expect(internals.ai.runMain.mock.calls[0]?.[0].currentTimeContext).toContain(
        "Local: 2026-07-24 23:59:50",
      );
      expect(internals.ai.runMain.mock.calls[1]?.[0].currentTimeContext).toContain(
        "Local: 2026-07-24 23:59:55",
      );
      const persisted = await DatabaseConnector.instance.database
        .select()
        .from(memoriesTable)
        .where(eq(memoriesTable.chatId, chatId))
        .orderBy(asc(memoriesTable.id));
      expect(persisted.map((message) => message.createdAt)).toEqual([firstArrival, secondArrival]);
    } finally {
      release();
      setSystemTime();
    }
  });

  test("reuses the previous request prefix with persisted message times across days", async () => {
    const chatId = "discord:cache-prefix";
    const { internals, settings } = await setupHandler(chatId);
    settings[EConfigKey.AiProvider] = EAiProvider.Openrouter;
    settings[EConfigKey.AiInstructionsTimezone] = "Europe/Warsaw";
    const previousApiKey = Bun.env.OPENROUTER_API_KEY;
    const previousProvider = aiModels.getProvider(EAiProvider.Openrouter);
    Bun.env.OPENROUTER_API_KEY = "cache-test-key";
    const faux = fauxProvider({
      provider: EAiProvider.Openrouter,
      models: [{ id: "google/gemini-3.1-pro-preview", reasoning: true }],
    });
    const requests: Array<{ context: TranscriptContext; model: Model<string> }> = [];
    faux.setResponses([
      (context, _options, _state, model) => {
        requests.push({
          context: {
            ...context,
            messages: structuredClone(context.messages),
          },
          model,
        });
        return fauxAssistantMessage("First reply");
      },
      (context, _options, _state, model) => {
        requests.push({
          context: {
            ...context,
            messages: structuredClone(context.messages),
          },
          model,
        });
        return fauxAssistantMessage("Second reply");
      },
    ]);
    aiModels.setProvider(faux.provider);
    const saved: TSelectMemory[] = [];
    let savedAt = new Date("2026-09-10T10:00:00.123Z");
    internals.conversations.saveUserMessage = mock(
      async (
        _db: TDatabaseHandle,
        chatId: string,
        channel: EMessagePlatform,
        author: ERole,
        message: string,
      ) => {
        const row: TSelectMemory = {
          id: saved.length + 1,
          chatId,
          channel,
          author,
          message,
          modelMessage: null,
          kind: "message",
          createdAt: savedAt,
          clientMessageId: null,
          attachments: null,
          steps: null,
          listFinished: null,
          reminderDone: null,
          command: null,
          researchRunId: null,
        };
        saved.push(row);
        return row;
      },
    );
    internals.ai.runMain = mock((args) => AgentHarness.instance.runMain(args));

    try {
      await turn(chatId, "What day is tomorrow?", savedAt.getTime());
      savedAt = new Date("2026-09-11T11:00:00.456Z");
      await turn(chatId, "And today?", savedAt.getTime());

      expect(requests).toHaveLength(2);
      const [first, second] = requests;
      if (first === undefined || second === undefined) {
        throw new Error("Expected two captured requests");
      }
      expect(getCurrentSystemPrompt(second.context.messages)).toBe(
        getCurrentSystemPrompt(first.context.messages),
      );
      expect(getCurrentTools(second.context.messages)).toEqual(
        getCurrentTools(first.context.messages),
      );
      const firstInput = convertResponsesMessages(first.model, first.context, new Set());
      const secondInput = convertResponsesMessages(second.model, second.context, new Set());
      expect(secondInput.slice(0, firstInput.length)).toEqual(firstInput);
      expect(JSON.stringify(firstInput)).toContain("UTC: 2026-09-10T10:00:00.123Z");
      expect(JSON.stringify(secondInput)).toContain("UTC: 2026-09-11T11:00:00.456Z");
      expect(JSON.stringify(firstInput)).toContain("Local: 2026-09-10 12:00:00");
      expect(saved[0]?.message).toBe("What day is tomorrow?");
      expect(saved[1]?.message).toBe("And today?");
    } finally {
      if (previousProvider !== undefined) {
        aiModels.setProvider(previousProvider);
      }
      if (previousApiKey === undefined) {
        delete Bun.env.OPENROUTER_API_KEY;
      } else {
        Bun.env.OPENROUTER_API_KEY = previousApiKey;
      }
    }
  });

  test("gives the model the image and stores only its reference", async () => {
    const chatId = "discord:image-turn";
    const { internals, settings } = await setupHandler(chatId);
    settings[EConfigKey.AiProvider] = EAiProvider.Openrouter;
    const previousApiKey = Bun.env.OPENROUTER_API_KEY;
    const previousProvider = aiModels.getProvider(EAiProvider.Openrouter);
    Bun.env.OPENROUTER_API_KEY = "image-test-key";
    const faux = fauxProvider({
      provider: EAiProvider.Openrouter,
      models: [{ id: "google/gemini-3.1-pro-preview", reasoning: true }],
    });
    const requests: TranscriptContext[] = [];
    faux.setResponses([
      (context) => {
        requests.push(structuredClone(context));
        return fauxAssistantMessage("A cat");
      },
      (context) => {
        requests.push(structuredClone(context));
        return fauxAssistantMessage("Grey");
      },
    ]);
    aiModels.setProvider(faux.provider);
    const fetchAttachment = mock(async () => new Uint8Array([1, 2, 3]));
    MessagingAdapter.instance.registerTransport({
      platform: EMessagePlatform.Discord,
      sendText: async () => undefined,
      fetchAttachment,
      deleteAttachment: async () => undefined,
    });
    internals.conversations = ConversationStore.instance as never;
    internals.ai.runMain = mock((args) => AgentHarness.instance.runMain(args));
    const ref = {
      id: "message-1:attachment-1",
      mimeType: "image/png",
      channel: EMessagePlatform.Discord,
      sourceAddress: "image-turn",
    };
    const image = { type: "image", data: "AQID", mimeType: "image/png" };

    try {
      await EventBus.instance.publish({
        type: EEventType.TurnRequested,
        source: "test",
        key: chatId,
        trace: { ...TEST_TRACE, chatId },
        payload: {
          ...testMessageOrigin(chatId, EMessagePlatform.Discord),
          content: "What is this?",
          attachments: [ref],
          receivedAt: Date.now(),
        },
        causationId: undefined,
        dedupeKey: undefined,
      });
      await EventBus.instance.idle();
      await turn(chatId, "What colour is it?");

      expect(JSON.stringify(requests[0]?.messages)).toContain(JSON.stringify(image));
      // the next turn fetches the image in the history again
      expect(JSON.stringify(requests[1]?.messages)).toContain(JSON.stringify(image));
      expect(fetchAttachment).toHaveBeenCalledTimes(2);
      expect(fetchAttachment).toHaveBeenCalledWith(ref, 5 * 1024 * 1024);

      const rows = await DatabaseConnector.instance.database
        .select()
        .from(memoriesTable)
        .where(eq(memoriesTable.chatId, chatId))
        .orderBy(asc(memoriesTable.id));
      expect(rows[0]?.message).toBe("What is this? [Image]");
      expect(rows[0]?.modelMessage).not.toContain("AQID");
      expect(JSON.parse(rows[0]?.modelMessage ?? "null").content.at(-1)).toEqual({
        type: "text",
        text: "[Image]",
        attachment: ref,
      });
    } finally {
      if (previousProvider !== undefined) {
        aiModels.setProvider(previousProvider);
      }
      if (previousApiKey === undefined) {
        delete Bun.env.OPENROUTER_API_KEY;
      } else {
        Bun.env.OPENROUTER_API_KEY = previousApiKey;
      }
    }
  });

  test("stores a turn's tool calls on its reply for history, and none for a turn without tools", async () => {
    const chatId = "discord:reply-steps";
    const { internals, settings } = await setupHandler(chatId);
    settings[EConfigKey.AiProvider] = EAiProvider.Openrouter;
    const previousApiKey = Bun.env.OPENROUTER_API_KEY;
    const previousProvider = aiModels.getProvider(EAiProvider.Openrouter);
    Bun.env.OPENROUTER_API_KEY = "steps-test-key";
    const faux = fauxProvider({
      provider: EAiProvider.Openrouter,
      models: [
        { id: "google/gemini-3.1-pro-preview", reasoning: true },
        { id: "google/gemini-3-flash-preview", reasoning: true },
      ],
    });
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall("delegate-memory", { task: "Recall the trip" }, { id: "delegate-1" }),
      ),
      fauxAssistantMessage("The trip was to Oslo."),
      fauxAssistantMessage("You went to Oslo."),
      fauxAssistantMessage("Hello again."),
    ]);
    aiModels.setProvider(faux.provider);
    internals.conversations = ConversationStore.instance as never;
    internals.ai.runMain = mock((args) => AgentHarness.instance.runMain(args));

    try {
      await turn(chatId, "Where did I go?");
      await turn(chatId, "Hi");

      const history = await listHistory(DatabaseConnector.instance.database, chatId, undefined, 10);
      const replies = history.filter((message) => message.author === "assistant");
      expect(replies.map((reply) => reply.text)).toEqual(["You went to Oslo.", "Hello again."]);
      expect(replies[0]?.steps).toEqual([
        {
          tool: "delegate-memory",
          label: "Delegate memory",
          detail: "Recall the trip",
          startedAt: expect.any(Number),
          durationMs: expect.any(Number),
          failed: false,
        },
      ]);
      expect(replies[1]?.steps).toBeUndefined();
    } finally {
      if (previousProvider !== undefined) {
        aiModels.setProvider(previousProvider);
      }
      if (previousApiKey === undefined) {
        delete Bun.env.OPENROUTER_API_KEY;
      } else {
        Bun.env.OPENROUTER_API_KEY = previousApiKey;
      }
    }
  });

  test("!stop ends a turn inside a delegated agent without a failure, and the next message is answered", async () => {
    const chatId = "discord:stop-turn";
    Commands.instance.setup();
    ResearchService.instance.setup();
    const { internals, settings } = await setupHandler(chatId);
    settings[EConfigKey.AiProvider] = EAiProvider.Openrouter;
    const previousApiKey = Bun.env.OPENROUTER_API_KEY;
    const previousProvider = aiModels.getProvider(EAiProvider.Openrouter);
    Bun.env.OPENROUTER_API_KEY = "stop-test-key";
    const faux = fauxProvider({
      provider: EAiProvider.Openrouter,
      models: [
        { id: "google/gemini-3.1-pro-preview", reasoning: true },
        { id: "google/gemini-3-flash-preview", reasoning: true },
      ],
    });
    let delegated = false;
    const requests: TranscriptContext[] = [];
    faux.setResponses([
      fauxAssistantMessage(
        fauxToolCall("delegate-memory", { task: "Recall the trip" }, { id: "delegate-1" }),
      ),
      // the delegated agent's request, open until the turn is stopped
      async (_context, options) => {
        delegated = true;
        await new Promise((resolve) => options?.signal?.addEventListener("abort", resolve));
        return fauxAssistantMessage("Never sent");
      },
      (context) => {
        requests.push(structuredClone(context));
        return fauxAssistantMessage("Hello again.");
      },
    ]);
    aiModels.setProvider(faux.provider);
    internals.conversations = ConversationStore.instance as never;
    internals.ai.runMain = mock((args) => AgentHarness.instance.runMain(args));
    const send = (content: string) =>
      EventBus.instance.publish({
        type: EEventType.MessageAuthorized,
        source: "test",
        key: chatId,
        trace: { ...TEST_TRACE, chatId },
        payload: {
          ...testMessageOrigin(chatId, EMessagePlatform.Discord),
          content,
          attachments: [],
          receivedAt: Date.now(),
        },
        causationId: undefined,
        dedupeKey: undefined,
      });

    try {
      await send("Where did I go?");
      await waitFor(() => delegated);
      await send("!stop");
      await EventBus.instance.idle();
      await send("Hi");
      await EventBus.instance.idle();
      await send("!stop");
      await EventBus.instance.idle();

      const replies = await payloadsOf(EEventType.ReplyReady);
      expect(replies.map((reply) => (reply as { text: string }).text)).toEqual([
        "Stopped.",
        "Hello again.",
        "Nothing is running.",
      ]);
      expect(await payloadsOf(EEventType.TurnFailed)).toEqual([]);
      expect(await payloadsOf(EEventType.TurnCompleted)).toHaveLength(2);
      // the next turn's model sees the stopped turn: its request, its tool call and the note
      const replayed = JSON.stringify(requests[0]?.messages);
      expect(replayed).toContain("Where did I go?");
      expect(replayed).toContain("delegate-1");
      expect(replayed).toContain("The user stopped this turn before it finished.");

      const history = await listHistory(DatabaseConnector.instance.database, chatId, undefined, 10);
      expect(
        history.filter((row) => row.author === "assistant").map((row) => [row.text, row.steps]),
      ).toEqual([
        [
          "The user stopped this turn before it finished.",
          [expect.objectContaining({ tool: "delegate-memory", failed: true })],
        ],
        ["Hello again.", undefined],
      ]);
    } finally {
      if (previousProvider !== undefined) {
        aiModels.setProvider(previousProvider);
      }
      if (previousApiKey === undefined) {
        delete Bun.env.OPENROUTER_API_KEY;
      } else {
        Bun.env.OPENROUTER_API_KEY = previousApiKey;
      }
    }
  });

  test("a message sent while the turn runs goes into it, and its own request runs no second turn", async () => {
    const chatId = "discord:steered";
    const { internals } = await setupHandler(chatId);
    const { release, delivered } = holdFirstRun(internals, true);
    const receivedAt = Date.UTC(2026, 6, 24, 10);

    await requestTurn(chatId, "Check calendar");
    await waitForCall(internals.ai.runMain, 1);
    await requestTurn(chatId, "And Friday?", receivedAt, { clientMessageId: "client-2" });
    await waitFor(() => delivered.length === 1);
    release.resolve();
    await EventBus.instance.idle();

    expect(delivered[0]?.text).toStartWith("Message received at:\nUTC: 2026-07-24T10:00:00.000Z");
    expect(delivered[0]?.text).toEndWith("\n\nAnd Friday?");
    expect(internals.ai.runMain).toHaveBeenCalledTimes(1);
    expect(internals.conversations.saveTurn.mock.calls[0]?.[7]).toEqual(
      new Map([
        [
          1,
          {
            channel: EMessagePlatform.Discord,
            text: "And Friday?",
            createdAt: new Date(receivedAt),
            clientMessageId: "client-2",
            attachments: [],
          },
        ],
      ]),
    );
    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), text: "Both answered" },
    ]);
    expect(await payloadsOf(EEventType.TurnCompleted)).toHaveLength(1);
    expect(await deliveryStatus(EEventType.TurnRequested, "conversation")).toEqual([
      "done",
      "done",
    ]);
  });

  test("a message the run ended without taking in runs as its own turn", async () => {
    const chatId = "discord:steered-too-late";
    const { internals } = await setupHandler(chatId);
    const { release, delivered } = holdFirstRun(internals, false);

    await requestTurn(chatId, "Check calendar");
    await waitForCall(internals.ai.runMain, 1);
    await requestTurn(chatId, "And Friday?");
    await waitFor(() => delivered.length === 1);
    release.resolve();
    await EventBus.instance.idle();

    expect(internals.ai.runMain).toHaveBeenCalledTimes(2);
    expect(internals.ai.runMain.mock.calls[1]?.[0].prompt).toBe("And Friday?");
    expect(internals.conversations.saveTurn.mock.calls[0]?.[7]).toEqual(new Map());
    expect(
      (await payloadsOf(EEventType.ReplyReady)).map((reply) => (reply as { text: string }).text),
    ).toEqual(["Reply to Check calendar", "Reply to And Friday?"]);
  });

  test.each([
    ["channel", { channel: EMessagePlatform.Signal }],
    ["reply address", { replyAddress: "someone-else" }],
  ])("a message from another %s is not offered to the running turn", async (_name, overrides) => {
    const chatId = "discord:steered-elsewhere";
    const { internals } = await setupHandler(chatId);
    const { release, delivered } = holdFirstRun(internals, true);

    await requestTurn(chatId, "Check calendar");
    await waitForCall(internals.ai.runMain, 1);
    await requestTurn(chatId, "And Friday?", Date.now(), overrides);
    await flushAsyncWork();
    release.resolve();
    await EventBus.instance.idle();

    expect(delivered).toEqual([]);
    expect(internals.ai.runMain).toHaveBeenCalledTimes(2);
    expect(internals.ai.runMain.mock.calls[1]?.[0].prompt).toBe("And Friday?");
    expect(await payloadsOf(EEventType.ReplyReady)).toHaveLength(2);
  });

  test("a message that waits behind the running turn keeps a later one from steering past it", async () => {
    const chatId = "discord:steered-in-order";
    const { internals } = await setupHandler(chatId);
    const { release, delivered } = holdFirstRun(internals, true);

    await requestTurn(chatId, "Check calendar");
    await waitForCall(internals.ai.runMain, 1);
    await requestTurn(chatId, "From elsewhere", Date.now(), { replyAddress: "someone-else" });
    await requestTurn(chatId, "And Friday?");
    await flushAsyncWork();
    release.resolve();
    await EventBus.instance.idle();

    expect(delivered).toEqual([]);
    expect(internals.ai.runMain.mock.calls.map(([args]) => args.prompt)).toEqual([
      "Check calendar",
      "From elsewhere",
      "And Friday?",
    ]);
  });

  test("a failed run stores the message it took in, and that message runs no turn of its own", async () => {
    const chatId = "discord:steered-failed";
    const { internals } = await setupHandler(chatId);
    const release = Promise.withResolvers<void>();
    const delivered: TSteeredMessage[] = [];
    internals.ai.runMain = mock(async (args: Parameters<AgentHarness["runMain"]>[0]) => {
      await args.steering?.attach(async (message) => {
        delivered.push(message);
      });
      await release.promise;
      args.steering?.close();
      return {
        text: undefined,
        iterations: 1,
        toolCallCount: 0,
        stopReason: "error",
        messages: [
          { role: "user", content: args.prompt, timestamp: Date.now() },
          ...delivered.map(
            (message): Message => ({
              role: "user",
              content: [{ type: "text", text: message.text }],
              timestamp: message.timestamp,
            }),
          ),
          fauxAssistantMessage("", { stopReason: "error" }),
        ],
        steered: delivered.map((message, index) => ({
          index: index + 1,
          requestId: message.requestId,
        })),
      };
    });
    const receivedAt = Date.now();

    await requestTurn(chatId, "Check calendar");
    await waitForCall(internals.ai.runMain, 1);
    await requestTurn(chatId, "And Friday?", receivedAt, { clientMessageId: "client-2" });
    await waitFor(() => delivered.length === 1);
    release.resolve();
    await EventBus.instance.idle();

    expect(internals.ai.runMain).toHaveBeenCalledTimes(1);
    expect(internals.conversations.saveTurn.mock.calls[0]?.[7]).toEqual(
      new Map([
        [
          1,
          {
            channel: EMessagePlatform.Discord,
            text: "And Friday?",
            createdAt: new Date(receivedAt),
            clientMessageId: "client-2",
            attachments: [],
          },
        ],
      ]),
    );
    expect(await payloadsOf(EEventType.ReplyReady)).toHaveLength(1);
    expect(await payloadsOf(EEventType.TurnFailed)).toHaveLength(1);
  });

  test("reply.ready commits before compaction ends, and the next turn.requested starts after it", async () => {
    const chatId = "discord:compaction-order";
    const { internals } = await setupHandler(chatId);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    internals.ai.compactConversation = mock(async (state) => {
      if (!first) {
        return undefined;
      }
      first = false;
      await gate;
      return { state: { ...state, summary: "We chose the train", summaryTimestamp: 1 }, usage: {} };
    });

    await requestTurn(chatId, "first");
    await waitForCall(internals.ai.compactConversation, 1);
    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), text: "Final answer" },
    ]);
    expect(await deliveryStatus(EEventType.TurnRequested, "conversation")).toEqual(["done"]);

    await requestTurn(chatId, "second");
    await flushAsyncWork();
    expect(internals.ai.runMain).toHaveBeenCalledTimes(1);
    release();
    await EventBus.instance.idle();
    expect(internals.ai.runMain.mock.calls[1]?.[0].conversation.summary).toBe("We chose the train");
  });

  test("keeps original context if saving the summary fails and retries before the next turn", async () => {
    const chatId = "discord:compaction-retry";
    const { internals } = await setupHandler(chatId);
    internals.ai.compactConversation = mock(async (state) => ({
      state: { ...state, summary: "compact summary", summaryTimestamp: 1 },
      usage: {},
    }));
    internals.conversations.saveSummary.mockImplementationOnce(async () => {
      throw new Error("summary write failed");
    });

    await turn(chatId, "first");
    expect(internals.conversations.saveSummary).toHaveBeenCalledTimes(1);
    expect((await internals.conversations.load())?.summary).toBe("");
    await turn(chatId, "first");
    expect(internals.ai.runMain.mock.calls[1]?.[0].conversation.summary).toBe("compact summary");
  });

  test("takes an immutable settings snapshot", async () => {
    const chatId = "signal:1";
    const { internals } = await setupHandler(chatId);
    const sharedSettings = structuredClone(DefaultConfigRecord);
    (SettingsService as unknown as { _instance: unknown })._instance = {
      getAll: mock(async () => ({ ...sharedSettings })),
    };
    let capturedSettings: typeof DefaultConfigRecord | undefined;
    internals.ai.runMain = mock(async (args) => {
      capturedSettings = args.settings;
      return finalResponse("Done");
    });

    await turn(chatId, "change my settings");
    sharedSettings[EConfigKey.AiInstructionsTimezone] = "Asia/Tokyo";

    expect(capturedSettings).not.toBe(sharedSettings);
    expect(capturedSettings?.[EConfigKey.AiInstructionsTimezone]).toBe(
      DefaultConfigRecord[EConfigKey.AiInstructionsTimezone],
    );
    expect(internals.ai.runMain).toHaveBeenCalledTimes(1);
  });

  test("a failed user-message save publishes turn.failed and the failure reply, never a model reply", async () => {
    const chatId = "discord:user-save-failure";
    const { internals, memory } = await setupHandler(chatId);
    internals.conversations.saveUserMessage = mock(async () => {
      throw new Error("database unavailable");
    });

    await turn(chatId, "remember this");

    expect(internals.ai.runMain).not.toHaveBeenCalled();
    expect(internals.conversations.saveUserMessage).toHaveBeenCalledTimes(1);
    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      {
        ...testMessageOrigin(chatId, EMessagePlatform.Discord),
        text: "Something went wrong.",
        display: { text: "Something went wrong." },
      },
    ]);
    expect(await payloadsOf(EEventType.TurnFailed)).toEqual([
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), reason: "error" },
    ]);
    expect(await payloadsOf(EEventType.TurnStarted)).toEqual([]);
    expect(await payloadsOf(EEventType.TurnCompleted)).toEqual([]);
    expect(memory.loadLiveFactWindow).not.toHaveBeenCalled();
  });

  test("a failed turn save publishes turn.failed and the failure reply, never a model reply", async () => {
    const chatId = "discord:assistant-save-failure";
    const { internals, memory } = await setupHandler(chatId);
    internals.conversations.saveTurn = mock(async () => {
      throw new Error("database unavailable");
    });

    await turn(chatId, "hello");

    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      {
        ...testMessageOrigin(chatId, EMessagePlatform.Discord),
        text: "Something went wrong.",
        display: { text: "Something went wrong." },
      },
    ]);
    expect(await payloadsOf(EEventType.TurnFailed)).toEqual([
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), reason: "error" },
    ]);
    expect(await payloadsOf(EEventType.TurnCompleted)).toEqual([]);
    expect(await deliveryStatus(EEventType.TurnRequested, "conversation")).toEqual(["done"]);
    expect(memory.loadLiveFactWindow).not.toHaveBeenCalled();
  });

  test("a turn whose save fails once is kept, ending in a note that it failed, for the next turn", async () => {
    const chatId = "discord:save-fails-once";
    const { internals } = await setupHandler(chatId);
    internals.ai.runMain = mock(async (args: Parameters<AgentHarness["runMain"]>[0]) => ({
      ...finalResponse("Created the event"),
      messages: [
        { role: "user", content: args.prompt, timestamp: Date.now() },
        fauxAssistantMessage("Created the event"),
      ],
    }));
    internals.conversations.saveTurn.mockImplementationOnce(async () => {
      throw new Error("database unavailable");
    });

    await turn(chatId, "Book the dentist");
    await turn(chatId, "try again");

    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      {
        ...testMessageOrigin(chatId, EMessagePlatform.Discord),
        text: "Something went wrong.",
        display: { text: "Something went wrong." },
      },
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), text: "Created the event" },
    ]);
    expect(
      internals.ai.runMain.mock.calls[1]?.[0].conversation.entries.map(
        (entry: { message: Message }) => entry.message.content,
      ),
    ).toEqual([
      "Book the dentist",
      [
        {
          type: "text",
          text: "This turn failed before it finished, and the user got an error message instead of a reply.",
        },
      ],
    ]);
  });

  test("a stalled memory lane does not delay the next reply", async () => {
    const chatId = "discord:stalled";
    const { memory } = await setupHandler(chatId);
    memory.loadLiveFactWindow = mock(() => new Promise(() => undefined));

    await requestTurn(chatId, "first");
    await waitForCall(memory.loadLiveFactWindow, 1);
    await requestTurn(chatId, "second");

    await waitFor(async () => (await payloadsOf(EEventType.ReplyReady)).length === 2);
    expect(await deliveryStatus(EEventType.TurnRequested, "conversation")).toEqual([
      "done",
      "done",
    ]);
  });

  test("a memory search waits behind a slow post-turn drain on the chat's memory lane", async () => {
    const chatId = "discord:search";
    const { memory } = await setupHandler(chatId);
    const drain = Promise.withResolvers<void>();
    const steps: string[] = [];
    memory.loadLiveFactWindow = mock(async () => {
      if (memory.loadLiveFactWindow.mock.calls.length === 1) {
        await drain.promise;
        steps.push("turn drain");
      }

      return emptyWindow(chatId);
    });
    const singletons = [EmbeddingClient, Memory] as unknown as { _instance: unknown }[];
    const originals = singletons.map((singleton) => singleton._instance);
    (EmbeddingClient as unknown as { _instance: unknown })._instance = {
      embedQuery: mock(async () => [0.1]),
    };
    (Memory as unknown as { _instance: unknown })._instance = {
      searchFacts: mock(async () => {
        steps.push("search");
        return [];
      }),
    };

    try {
      await requestTurn(chatId, "My bike is red.");
      await waitForCall(memory.loadLiveFactWindow, 1);
      const search = searchMemory
        .createAgentTool({
          conversationKey: chatId,
          ownerKey: chatId,
          settings: DefaultConfigRecord,
          trace: TEST_TRACE,
          events: testEventRequester,
          verifySettings: mock(async () => undefined),
          runScheduledTask: mock(async () => {
            throw new Error("not used");
          }),
        })
        .execute("call", { query: "bike colour" });
      await Bun.sleep(20);
      expect(steps).toEqual([]);

      drain.resolve();
      expect((await search).details).toEqual({ facts: [] });
      expect(steps).toEqual(["turn drain", "search"]);
      expect(await deliveryStatus(EEventType.MemoryFactsRefreshRequested, "memory")).toEqual([
        "done",
      ]);
    } finally {
      singletons.forEach((singleton, index) => {
        singleton._instance = originals[index];
      });
    }
  });

  test("drains contiguous live windows until caught up", async () => {
    const chatId = "discord:drain";
    const { memory, distiller } = await setupHandler(chatId);
    const windows = [
      populatedWindow(chatId, 1),
      populatedWindow(chatId, 2),
      emptyWindow(chatId, 2),
    ];
    memory.loadLiveFactWindow = mock(async () => {
      const window = windows.shift();
      if (window === undefined) {
        throw new Error("Unexpected extra window load");
      }

      return window;
    });

    await turn(chatId, "two facts");

    expect(memory.loadLiveFactWindow).toHaveBeenCalledTimes(3);
    expect(distiller.processWindow).toHaveBeenCalledTimes(2);
    expect(distiller.processWindow.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        window: populatedWindow(chatId, 1),
      }),
    );
    expect(distiller.processWindow.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        window: populatedWindow(chatId, 2),
      }),
    );
  });

  test("a failed drain is acked and the next turn.completed retries the window", async () => {
    const chatId = "discord:retry";
    const { memory, distiller } = await setupHandler(chatId);
    const retryWindow = populatedWindow(chatId, 5);
    let loadCount = 0;
    memory.loadLiveFactWindow = mock(async () => {
      loadCount += 1;
      if (loadCount <= 2) {
        return retryWindow;
      }

      return emptyWindow(chatId, 5);
    });
    let processCount = 0;
    distiller.processWindow = mock(async () => {
      processCount += 1;
      if (processCount === 1) {
        throw new Error("embedding failed");
      }
    });

    await turn(chatId, "first turn");

    expect(memory.loadLiveFactWindow).toHaveBeenCalledTimes(1);
    expect(await deliveryStatus(EEventType.TurnCompleted, "memory")).toEqual(["done"]);

    await turn(chatId, "second turn");

    expect(memory.loadLiveFactWindow).toHaveBeenCalledTimes(3);
    expect(distiller.processWindow).toHaveBeenCalledTimes(2);
    expect(distiller.processWindow.mock.calls[0]?.[0].window).toEqual(retryWindow);
    expect(distiller.processWindow.mock.calls[1]?.[0].window).toEqual(retryWindow);
    expect(await deliveryStatus(EEventType.TurnCompleted, "memory")).toEqual(["done", "done"]);
  });

  test.each([
    "error",
    "serialized-tool-call",
    "forced-finalization-failed",
  ])("the next turn sees the tool calls of a turn that ended with %s, and a note that it failed", async (stopReason) => {
    await aiCredentials.modify(EAiProvider.OpencodeGo, async () => ({
      type: "oauth",
      access: "access",
      refresh: "refresh",
      expires: Date.now() + 60 * 60 * 1000,
    }));
    const chatId = `discord:failed-${stopReason}`;
    const { internals, memory } = await setupHandler(chatId, "unused");
    internals.conversations = ConversationStore.instance as never;
    const call = fauxAssistantMessage(
      fauxToolCall("create-event", { title: "Dentist" }, { id: "event-1" }),
    );
    const result: Message = {
      role: "toolResult",
      toolCallId: "event-1",
      toolName: "create-event",
      content: [{ type: "text", text: "Created" }],
      isError: false,
      timestamp: Date.now(),
    };
    internals.ai.runMain = mock(async (args: Parameters<AgentHarness["runMain"]>[0]) => {
      if (internals.ai.runMain.mock.calls.length > 1) {
        return finalResponse("Already done");
      }
      return {
        text: undefined,
        iterations: 2,
        toolCallCount: 1,
        stopReason,
        messages: [
          { role: "user", content: args.prompt, timestamp: Date.now() },
          call,
          result,
          fauxAssistantMessage("rejected transcript", { stopReason: "error" }),
        ],
        steered: [],
      };
    });

    await turn(chatId, "Book the dentist");

    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      {
        ...testMessageOrigin(chatId, EMessagePlatform.Discord),
        text: "Something went wrong.",
        display: { text: "Something went wrong." },
      },
    ]);
    expect(await payloadsOf(EEventType.TurnFailed)).toEqual([
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), reason: "no_final_response" },
    ]);
    expect(memory.loadLiveFactWindow).not.toHaveBeenCalled();
    await turn(chatId, "try again");
    const replayed = internals.ai.runMain.mock.calls[1]?.[0].conversation.entries.map(
      (entry: { message: Message }) => entry.message,
    );
    expect(replayed).toEqual([
      expect.objectContaining({ role: "user", content: "Book the dentist" }),
      call,
      result,
      {
        ...fauxAssistantMessage("rejected transcript", { stopReason: "error" }),
        content: [
          {
            type: "text",
            text: "This turn failed before it finished, and the user got an error message instead of a reply.",
          },
        ],
        stopReason: "stop",
        timestamp: expect.any(Number),
      },
    ]);
    await aiCredentials.delete(EAiProvider.OpencodeGo);
  });

  test("replies with the login command when the selected provider is not connected", async () => {
    const chatId = "discord:3";
    const { internals } = await setupHandler(chatId, "unused");
    internals.ai.runMain = mock(async () => ({
      text: undefined,
      iterations: 1,
      toolCallCount: 0,
      stopReason: "error",
      messages: [],
      steered: [],
    }));

    await turn(chatId, "hello");

    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      {
        ...testMessageOrigin(chatId, EMessagePlatform.Discord),
        text: "opencode-go is not connected. Run !ai-auth login opencode-go.",
        display: { text: "opencode-go is not connected. Run !ai-auth login opencode-go." },
      },
    ]);
  });

  test("replies that the Anthropic credit ran out when the model request fails for it", async () => {
    const chatId = "discord:anthropic-credit";
    const { internals } = await setupHandler(chatId, "unused");
    internals.ai.runMain = mock(async (args: Parameters<AgentHarness["runMain"]>[0]) => ({
      text: undefined,
      iterations: 1,
      toolCallCount: 0,
      stopReason: "error",
      messages: [
        { role: "user", content: args.prompt, timestamp: Date.now() },
        {
          ...fauxAssistantMessage("", { stopReason: "error" }),
          provider: EAiProvider.Anthropic,
          errorMessage:
            '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
        },
      ],
      steered: [],
    }));

    await turn(chatId, "hello");

    const reply =
      "The Anthropic API credit has run out. It comes back with the next monthly credit, or buy credits in the Claude Console.";
    expect(await payloadsOf(EEventType.ReplyReady)).toEqual([
      {
        ...testMessageOrigin(chatId, EMessagePlatform.Discord),
        text: reply,
        display: { text: reply },
      },
    ]);
  });

  test("a redelivered turn.requested with a stored turn.started sends the interrupted reply without the model", async () => {
    const chatId = `discord:interrupted-${crypto.randomUUID()}`;
    (SettingsService as unknown as { _instance: unknown })._instance = {
      getAll: mock(async () => DefaultConfigRecord),
    };
    const stalled = mock(() => new Promise(() => undefined));
    Object.assign(MessageHandler.instance, {
      ai: { runMain: stalled, compactConversation: mock(async () => undefined) },
    });
    MessageHandler.instance.setup();
    await EventBus.instance.start();
    await requestTurn(chatId, "book the flight");
    await waitForCall(stalled, 1);

    // restart: the stalled attempt dies with the old bus and handler
    await EventBus.instance.stop();
    reset();
    (SettingsService as unknown as { _instance: unknown })._instance = {
      getAll: mock(async () => DefaultConfigRecord),
    };
    const runMain = mock(async () => finalResponse("unused"));
    Object.assign(MessageHandler.instance, {
      ai: { runMain, compactConversation: mock(async () => undefined) },
    });
    const sendText = mock(async (_chatId: string, _text: string) => undefined);
    const adapter = MessagingAdapter.instance;
    Object.assign(adapter, { outboundBackoffMs: [] });
    adapter.registerTransport({
      platform: EMessagePlatform.Discord,
      sendText,
      fetchAttachment: async () => new Uint8Array(),
      deleteAttachment: async () => undefined,
    });
    MessageHandler.instance.setup();
    adapter.setup();
    await EventBus.instance.start();
    await EventBus.instance.idle();

    const interrupted =
      "I was restarted while answering, so that reply is lost. Some actions may already be done. Check before asking again.";
    expect(runMain).not.toHaveBeenCalled();
    expect(sendText.mock.calls).toEqual([[chatId.slice("discord:".length), interrupted]]);
    expect(await payloadsOf(EEventType.TurnFailed)).toEqual([
      { ...testMessageOrigin(chatId, EMessagePlatform.Discord), reason: "interrupted" },
    ]);
    const memories = await DatabaseConnector.instance.database
      .select()
      .from(memoriesTable)
      .where(eq(memoriesTable.chatId, chatId))
      .orderBy(asc(memoriesTable.id));
    expect(memories.map((row) => row.message)).toEqual([
      "book the flight",
      expect.stringContaining("interrupted by a restart"),
      interrupted,
    ]);
  });
});
