import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { TBehaviorTraceContext } from "@bellaclaw/behavior-logs";
import { EEventType, eventsTable, factsTable, type TSelectMemory } from "@bellaclaw/database";
import { eq } from "drizzle-orm";
import { LlmClient, LlmResponseError } from "../ai/llm";
import { EModelPurpose, ERole } from "../ai/types";
import { ConversationStore } from "../conversation";
import { DatabaseConnector } from "../database";
import { linkTestAddress, resetEventTables, resetIdentityLinksTable } from "../database/test-utils";
import { EventBus, type TEventContext } from "../events";
import { IdentityService } from "../identity";
import { EMessagePlatform } from "../messaging/types";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { Memory } from ".";
import { FactDistiller } from "./distill";
import type { TFactSearchResult, TLiveFactWindow } from "./types";

const TEST_TRACE: TBehaviorTraceContext = {
  turnId: "test",
  chatId: undefined,
  platform: undefined,
};

type TDistillerInternals = {
  classifyExistingFacts(trace: TBehaviorTraceContext): Promise<void>;
  ai: {
    completeText: ReturnType<typeof mock>;
    completeJson: LlmClient["completeJson"];
  };
  embedding: {
    embedMany: ReturnType<typeof mock>;
  };
  memory: {
    findLiveFactCandidates: ReturnType<typeof mock>;
    commitLiveFactWindow: ReturnType<typeof mock>;
    loadLiveFactWindow: ReturnType<typeof mock>;
  };
  conversations: {
    findChatIds: ReturnType<typeof mock>;
  };
  processWindow: ReturnType<typeof mock>;
};

function makeMemory(id: number, author: ERole, message: string): TSelectMemory {
  return {
    id,
    chatId: "chat-comet",
    channel: EMessagePlatform.Signal,
    author,
    message,
    modelMessage: null,
    kind: "message",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    clientMessageId: null,
    attachments: null,
    steps: null,
    listFinished: null,
    reminderDone: null,
    command: null,
    researchRunId: null,
  };
}

function makeWindow(): TLiveFactWindow {
  return {
    state: {
      chatId: "chat-comet",
      lastProcessedMessageId: 10,
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    context: [makeMemory(9, ERole.User, "The ceramics club hosts workshops.")],
    messages: [
      makeMemory(11, ERole.User, "I attend on Tuesdays."),
      makeMemory(12, ERole.Assistant, "I will remember that."),
    ],
  };
}

function makeEmbedding(value: number): number[] {
  return Array.from({ length: 768 }, () => value);
}

function makeCandidate(id: number): TFactSearchResult {
  return {
    id,
    text: "The bicycle used to be named Spark.",
    createdAt: new Date("2025-12-01T00:00:00.000Z"),
    sourceMessageId: 4,
    distance: 0.1,
  };
}

function resetDistiller() {
  const DistillerWithInternals = FactDistiller as unknown as {
    _instance: unknown;
  };
  DistillerWithInternals._instance = undefined;
  (SettingsService as unknown as { _instance: unknown })._instance = undefined;
}

function setupDistiller() {
  const distiller = FactDistiller.instance;
  const internals = distiller as unknown as TDistillerInternals;
  // NOTE: completeJson runs for real on top of the mocked completeText, so parsing stays covered
  internals.ai = {
    completeText: mock(async () => undefined),
    completeJson: LlmClient.prototype.completeJson,
  };
  internals.embedding = {
    embedMany: mock(async () => undefined),
  };
  internals.memory = {
    findLiveFactCandidates: mock(async () => []),
    commitLiveFactWindow: mock(async () => ({ committed: true, facts: [] })),
    loadLiveFactWindow: mock(async () => ({ ...makeWindow(), messages: [] })),
  };
  internals.conversations = {
    findChatIds: mock(async () => []),
  };
  return { distiller, internals };
}

beforeEach(resetDistiller);
afterEach(resetDistiller);

describe("FactDistiller", () => {
  test("parses structured facts and marks only current user rows eligible", async () => {
    const { distiller, internals } = setupDistiller();
    const window = makeWindow();
    internals.ai.completeText = mock(
      async () =>
        '{"facts":[{"text":"The user attends ceramics on Tuesdays.","essential":false,"sourceMessageId":11}]}',
    );

    const result = await distiller.distill(window, DefaultConfigRecord, TEST_TRACE);

    expect(result).toEqual([
      {
        text: "The user attends ceramics on Tuesdays.",
        essential: false,
        sourceMessageId: 11,
      },
    ]);
    expect(internals.ai.completeText).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: EModelPurpose.Utility,
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    );
    const prompt = internals.ai.completeText.mock.calls[0]?.[0].prompt;
    expect(prompt).toContain("[id=9][user][CONTEXT ONLY] The ceramics club hosts workshops.");
    expect(prompt).toContain("[id=11][user][ELIGIBLE SOURCE] I attend on Tuesdays.");
    expect(prompt).toContain("[id=12][assistant][CONTEXT ONLY] I will remember that.");
  });

  test("rejects invalid JSON", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(async () => "not-json");

    const error = await distiller
      .distill(makeWindow(), DefaultConfigRecord, TEST_TRACE)
      .catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(LlmResponseError);
    expect(error).toHaveProperty("retryable", false);
  });

  test("parses a distillation reply wrapped in a code fence", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(
      async () =>
        '```json\n{"facts":[{"text":"The user attends ceramics on Tuesdays.","essential":false,"sourceMessageId":11}]}\n```',
    );

    await expect(distiller.distill(makeWindow(), DefaultConfigRecord, TEST_TRACE)).resolves.toEqual(
      [{ text: "The user attends ceramics on Tuesdays.", essential: false, sourceMessageId: 11 }],
    );
  });

  test("rejects an invalid structured response", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(async () => '{"facts":[{"text":"Missing provenance"}]}');

    const error = await distiller
      .distill(makeWindow(), DefaultConfigRecord, TEST_TRACE)
      .catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(LlmResponseError);
    expect(error).toHaveProperty("retryable", false);
  });

  test.each([
    ["assistant", 12],
    ["prior context", 9],
    ["unknown", 999],
  ])("drops a %s source ID", async (_label, sourceMessageId) => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(async () =>
      JSON.stringify({
        facts: [{ text: "An ineligible claim.", essential: false, sourceMessageId }],
      }),
    );

    await expect(distiller.distill(makeWindow(), DefaultConfigRecord, TEST_TRACE)).resolves.toEqual(
      [],
    );
  });

  test("commits a grounded claim followed by a comma and question", async () => {
    const { distiller, internals } = setupDistiller();
    const window = makeWindow();
    window.messages = [makeMemory(11, ERole.User, "Mam rower o imieniu Kometa, co o nim myślisz?")];
    internals.ai.completeText = mock(
      async () =>
        '{"facts":[{"text":"The user has a bicycle named Kometa.","essential":false,"sourceMessageId":11}]}',
    );

    const vector = makeEmbedding(0.25);
    internals.embedding.embedMany = mock(async () => [vector]);

    await expect(
      distiller.processWindow({
        window,
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.memory.commitLiveFactWindow).toHaveBeenCalledWith({
      chatId: "chat-comet",
      ownerKey: "chat-comet",
      expectedLastProcessedMessageId: 10,
      lastProcessedMessageId: 11,
      facts: [
        {
          text: "The user has a bicycle named Kometa.",
          essential: false,
          sourceMessageId: 11,
          embedding: vector,
          supersedesFactIds: [],
        },
      ],
    });
  });

  test("checkpoints the conversation's window and looks up and writes the owner's facts", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(
      async () =>
        '{"facts":[{"text":"The user attends on Tuesdays.","essential":false,"sourceMessageId":11}]}',
    );
    const vector = makeEmbedding(0.25);
    internals.embedding.embedMany = mock(async () => [vector]);

    await distiller.processWindow({
      window: makeWindow(),
      ownerKey: "owner-comet",
      settings: DefaultConfigRecord,
      trace: TEST_TRACE,
    });

    expect(internals.memory.findLiveFactCandidates).toHaveBeenCalledWith("owner-comet", vector);
    expect(internals.memory.commitLiveFactWindow).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: "chat-comet", ownerKey: "owner-comet" }),
    );
  });

  test.each([
    "Czy jestem w zwiazku?",
    "Where does the user live?",
    "ユーザーはどこに住んでいますか？",
  ])("asks the utility model to extract no durable facts from a question: %s", async (message) => {
    const { distiller, internals } = setupDistiller();
    const window = makeWindow();
    window.messages = [makeMemory(11, ERole.User, message)];
    internals.ai.completeText = mock(async () => '{"facts":[]}');

    const result = await distiller.distill(window, DefaultConfigRecord, TEST_TRACE);

    expect(result).toEqual([]);
    expect(internals.ai.completeText).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: EModelPurpose.Utility,
        prompt: expect.stringContaining(`[id=11][user][ELIGIBLE SOURCE] ${message}`),
        instructions: expect.stringContaining(
          "Extract durable facts explicitly stated by the user.",
        ),
      }),
    );
    expect(internals.ai.completeText.mock.calls[0]?.[0].instructions).toContain(
      "Never record that the user asked a question",
    );
  });

  test("commits a zero-fact window and advances through the final assistant row", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(async () => '{"facts":[]}');
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.embedding.embedMany).not.toHaveBeenCalled();
    expect(internals.memory.findLiveFactCandidates).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledWith({
      chatId: "chat-comet",
      ownerKey: "chat-comet",
      expectedLastProcessedMessageId: 10,
      lastProcessedMessageId: 12,
      facts: [],
    });
  });

  test("retries once before skipping a window with unusable distillation output", async () => {
    const { distiller, internals } = setupDistiller();
    let calls = 0;
    internals.ai.completeText = mock(async () => {
      calls += 1;
      if (calls === 1) {
        return "not-json";
      }

      return '{"facts":[{"text":"The user attends ceramics on Tuesdays.","essential":false,"sourceMessageId":11}]}';
    });
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;
    internals.embedding.embedMany = mock(async () => [makeEmbedding(0.25)]);

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(calls).toBe(2);
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [expect.objectContaining({ text: "The user attends ceramics on Tuesdays." })],
      }),
    );
  });

  test("advances past a window whose distillation output is unusable on every attempt", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(async () => "not-json");
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(commit).toHaveBeenCalledWith({
      chatId: "chat-comet",
      ownerKey: "chat-comet",
      expectedLastProcessedMessageId: 10,
      lastProcessedMessageId: 12,
      facts: [],
    });
  });

  test("does not advance when the utility model is unavailable", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(async () => undefined);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).rejects.toThrow(new LlmResponseError("model returned no response", true));
    expect(commit).not.toHaveBeenCalled();
  });

  test("returns failure without candidate search or commit when embedding fails", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(
      async () =>
        '{"facts":[{"text":"The bicycle is named Comet.","essential":false,"sourceMessageId":11}]}',
    );
    internals.embedding.embedMany = mock(async () => undefined);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).rejects.toThrow("embedding failed");
    expect(internals.memory.findLiveFactCandidates).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  test("prepares a fact without supersession when there are no nearby candidates", async () => {
    const { distiller, internals } = setupDistiller();
    const vector = makeEmbedding(0.25);
    internals.ai.completeText = mock(
      async () =>
        '{"facts":[{"text":"The bicycle is named Comet.","essential":false,"sourceMessageId":11}]}',
    );
    internals.embedding.embedMany = mock(async () => [vector]);
    internals.memory.findLiveFactCandidates = mock(async () => []);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.embedding.embedMany).toHaveBeenCalledWith(["The bicycle is named Comet."]);
    expect(internals.memory.findLiveFactCandidates).toHaveBeenCalledWith("chat-comet", vector);
    expect(commit).toHaveBeenCalledWith({
      chatId: "chat-comet",
      ownerKey: "chat-comet",
      expectedLastProcessedMessageId: 10,
      lastProcessedMessageId: 12,
      facts: [
        {
          text: "The bicycle is named Comet.",
          essential: false,
          sourceMessageId: 11,
          embedding: vector,
          supersedesFactIds: [],
        },
      ],
    });
  });

  test.each([
    {
      label: "repeated facts in source order",
      reverse: false,
      distinct: false,
      sourceIndexes: [1],
    },
    {
      label: "repeated facts in reverse order",
      reverse: true,
      distinct: false,
      sourceIndexes: [1],
    },
    { label: "distinct facts", reverse: false, distinct: true, sourceIndexes: [0, 1] },
  ])("commits one live fact per exact text for $label", async (scenario) => {
    const { distiller, internals } = setupDistiller();
    const memory = Memory.instance;
    const chatId = `distill-${scenario.label}`;
    const vector = makeEmbedding(0.25);
    const firstText = "The user's bicycle is named Comet.";
    let secondText = firstText;
    if (scenario.distinct) {
      secondText = "The user's bicycle is blue.";
    }
    const first = await ConversationStore.instance.saveUserMessage(
      DatabaseConnector.instance.database,
      chatId,
      EMessagePlatform.Signal,
      ERole.User,
      firstText,
      new Date(),
      undefined,
      [],
    );
    const second = await ConversationStore.instance.saveUserMessage(
      DatabaseConnector.instance.database,
      chatId,
      EMessagePlatform.Signal,
      ERole.User,
      secondText,
      new Date(),
      undefined,
      [],
    );
    const sources = [first, second];
    const facts = [
      { text: firstText, essential: false, sourceMessageId: first.id },
      { text: secondText, essential: false, sourceMessageId: second.id },
    ];
    if (scenario.reverse) {
      facts.reverse();
    }
    Object.assign(distiller, { memory });
    internals.ai.completeText = mock(async () => JSON.stringify({ facts }));
    internals.embedding.embedMany = mock(async (texts: string[]) => texts.map(() => vector));

    await expect(
      distiller.processWindow({
        window: await memory.loadLiveFactWindow(chatId),
        ownerKey: chatId,
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    const expectedSources = scenario.sourceIndexes.map((index) => {
      const source = sources[index];
      if (source === undefined) {
        throw new Error("Expected a saved fact source");
      }
      return source;
    });
    expect(internals.embedding.embedMany).toHaveBeenCalledWith(
      expectedSources.map((source) => source.message),
    );
    const liveFacts = await memory.findLiveFactCandidates(chatId, vector);
    expect(
      liveFacts.map((fact) => ({ text: fact.text, sourceMessageId: fact.sourceMessageId })),
    ).toEqual(
      expectedSources.map((source) => ({ text: source.message, sourceMessageId: source.id })),
    );
    expect((await memory.loadLiveFactWindow(chatId)).state.lastProcessedMessageId).toBe(second.id);
  });

  test("validates and commits an offered supersession candidate", async () => {
    const { distiller, internals } = setupDistiller();
    const vector = makeEmbedding(0.5);
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return '{"facts":[{"text":"The bicycle is now named Comet.","essential":false,"sourceMessageId":11}]}';
      }

      return '{"factIds":[44]}';
    });
    internals.embedding.embedMany = mock(async () => [vector]);
    internals.memory.findLiveFactCandidates = mock(async () => [makeCandidate(44)]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.ai.completeText).toHaveBeenCalledTimes(2);
    expect(internals.ai.completeText.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        purpose: EModelPurpose.Utility,
        prompt: expect.stringContaining("[id=44] The bicycle used to be named Spark."),
      }),
    );
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [expect.objectContaining({ supersedesFactIds: [44] })],
      }),
    );
  });

  test("retires every contradicted candidate, not just the closest one", async () => {
    const { distiller, internals } = setupDistiller();
    const vector = makeEmbedding(0.5);
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return '{"facts":[{"text":"The user timezone is Europe/Warsaw.","essential":false,"sourceMessageId":11}]}';
      }

      return '{"factIds":[44,45,44]}';
    });
    internals.embedding.embedMany = mock(async () => [vector]);
    internals.memory.findLiveFactCandidates = mock(async () => [
      makeCandidate(44),
      makeCandidate(45),
    ]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [expect.objectContaining({ supersedesFactIds: [44, 45] })],
      }),
    );
  });

  test("ignores a supersession ID that was not offered and keeps the old fact", async () => {
    const { distiller, internals } = setupDistiller();
    const vector = makeEmbedding(0.75);
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return '{"facts":[{"text":"The bicycle is now named Comet.","essential":false,"sourceMessageId":11}]}';
      }

      return '{"factIds":[99]}';
    });
    internals.embedding.embedMany = mock(async () => [vector]);
    internals.memory.findLiveFactCandidates = mock(async () => [makeCandidate(44)]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.ai.completeText).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [expect.objectContaining({ supersedesFactIds: [] })],
      }),
    );
  });

  test("accepts a supersession reply wrapped in a code fence", async () => {
    const { distiller, internals } = setupDistiller();
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return '{"facts":[{"text":"The bicycle is now named Comet.","essential":false,"sourceMessageId":11}]}';
      }

      return '```json\n{"factIds":[44]}\n```';
    });
    internals.embedding.embedMany = mock(async () => [makeEmbedding(0.5)]);
    internals.memory.findLiveFactCandidates = mock(async () => [makeCandidate(44)]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [expect.objectContaining({ supersedesFactIds: [44] })],
      }),
    );
  });

  test("saves the new fact without supersession after two unusable supersession replies", async () => {
    const { distiller, internals } = setupDistiller();
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return '{"facts":[{"text":"The bicycle is now named Comet.","essential":false,"sourceMessageId":11}]}';
      }

      return "not-json";
    });
    internals.embedding.embedMany = mock(async () => [makeEmbedding(0.5)]);
    internals.memory.findLiveFactCandidates = mock(async () => [makeCandidate(44)]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.ai.completeText).toHaveBeenCalledTimes(3);
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [
          expect.objectContaining({
            text: "The bicycle is now named Comet.",
            supersedesFactIds: [],
          }),
        ],
      }),
    );
  });

  test("does not commit when the supersession model returns no response", async () => {
    const { distiller, internals } = setupDistiller();
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return '{"facts":[{"text":"The bicycle is now named Comet.","essential":false,"sourceMessageId":11}]}';
      }

      return undefined;
    });
    internals.embedding.embedMany = mock(async () => [makeEmbedding(0.5)]);
    internals.memory.findLiveFactCandidates = mock(async () => [makeCandidate(44)]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).rejects.toThrow("model returned no response");
    expect(internals.ai.completeText).toHaveBeenCalledTimes(2);
    expect(commit).not.toHaveBeenCalled();
  });

  test("does not select the same supersession candidate twice in one window", async () => {
    const { distiller, internals } = setupDistiller();
    let completion = 0;
    internals.ai.completeText = mock(async () => {
      completion += 1;
      if (completion === 1) {
        return JSON.stringify({
          facts: [
            { text: "The bicycle is named Comet.", essential: false, sourceMessageId: 11 },
            { text: "The bicycle is blue.", essential: false, sourceMessageId: 11 },
          ],
        });
      }

      if (completion === 2) {
        return '{"factIds":[44]}';
      }

      throw new Error("Candidate 44 must not be offered twice");
    });
    internals.embedding.embedMany = mock(async () => [makeEmbedding(0.5), makeEmbedding(0.75)]);
    internals.memory.findLiveFactCandidates = mock(async () => [makeCandidate(44)]);
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).resolves.toBeUndefined();
    expect(internals.ai.completeText).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        facts: [
          expect.objectContaining({ supersedesFactIds: [44] }),
          expect.objectContaining({ supersedesFactIds: [] }),
        ],
      }),
    );
  });

  test("returns candidate-search failure without committing", async () => {
    const { distiller, internals } = setupDistiller();
    internals.ai.completeText = mock(
      async () =>
        '{"facts":[{"text":"The bicycle is named Comet.","essential":false,"sourceMessageId":11}]}',
    );
    internals.embedding.embedMany = mock(async () => [makeEmbedding(1)]);
    internals.memory.findLiveFactCandidates = mock(async () => {
      throw new Error("candidate database unavailable");
    });
    const commit = mock(async () => ({ committed: true as const, facts: [] }));
    internals.memory.commitLiveFactWindow = commit;

    await expect(
      distiller.processWindow({
        window: makeWindow(),
        ownerKey: "chat-comet",
        settings: DefaultConfigRecord,
        trace: TEST_TRACE,
      }),
    ).rejects.toThrow("candidate database unavailable");
    expect(commit).not.toHaveBeenCalled();
  });

  test("boot classifies existing live facts once per owner and retries incomplete batches", async () => {
    const { internals } = setupDistiller();
    const db = DatabaseConnector.instance.database;
    await db.delete(factsTable);
    const fact = {
      chatId: "one",
      createdAt: new Date(),
      embedding: makeEmbedding(0.1),
      sourceMessageId: 1,
    };
    await db.insert(factsTable).values([
      { ...fact, text: "Allergy" },
      { ...fact, text: "Bicycle" },
      { ...fact, text: "Other", chatId: "two" },
      { ...fact, text: "Already classified", essential: false },
      { ...fact, text: "Forgotten", forgottenAt: new Date() },
      { ...fact, text: "Replaced", supersededBy: 1 },
    ]);
    Object.assign(SettingsService, {
      _instance: { getAll: mock(async () => DefaultConfigRecord) },
    });
    const batches: string[][] = [];
    internals.ai.completeText = mock(async ({ prompt }: { prompt: string }) => {
      const rows: { id: number; text: string }[] = JSON.parse(prompt);
      batches.push(rows.map((row) => row.text));
      if (rows.length === 2 && batches.length <= 2) {
        rows.pop();
      }
      return JSON.stringify({
        facts: rows.map(({ id, text }) => ({ id, essential: text === "Allergy" })),
      });
    });
    try {
      for (let boot = 0; boot < 3; boot++) {
        await internals.classifyExistingFacts(TEST_TRACE);
      }
      expect(batches).toHaveLength(3);
      expect(batches.filter((batch) => batch.length === 2)).toEqual([
        ["Allergy", "Bicycle"],
        ["Allergy", "Bicycle"],
      ]);
      expect(batches).toContainEqual(["Other"]);
      const rows = await db
        .select({ essential: factsTable.essential })
        .from(factsTable)
        .orderBy(factsTable.id);
      expect(rows.map((row) => row.essential)).toEqual([true, false, false, false, null, null]);
      expect(internals.ai.completeText).toHaveBeenCalledWith(
        expect.objectContaining({ purpose: EModelPurpose.Utility }),
      );
    } finally {
      await db.delete(factsTable);
    }
  });

  test("app.started refreshes chats without an inbound message on their memory lane", async () => {
    await resetEventTables();
    Object.assign(EventBus, { _instance: undefined });
    const { distiller, internals } = setupDistiller();
    (SettingsService as unknown as { _instance: unknown })._instance = {
      getAll: mock(async () => DefaultConfigRecord),
    };
    const windows = [makeWindow(), { ...makeWindow(), messages: [] }];
    internals.memory.loadLiveFactWindow = mock(async () => windows.shift());
    internals.conversations.findChatIds = mock(async () => ["chat-comet"]);
    internals.processWindow = mock(async () => undefined);
    distiller.setup();
    const bus = EventBus.instance;

    try {
      await bus.start();
      await bus.publish({
        type: EEventType.AppStarted,
        source: "test",
        key: "global",
        trace: TEST_TRACE,
        payload: {},
        causationId: undefined,
        dedupeKey: undefined,
      });
      await bus.idle();

      expect(internals.processWindow.mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({ window: makeWindow() }),
      );
      const refreshed = await DatabaseConnector.instance.database
        .select({ key: eventsTable.key })
        .from(eventsTable)
        .where(eq(eventsTable.type, EEventType.MemoryFactsRefreshed));
      expect(refreshed).toEqual([{ key: "chat-comet" }]);
    } finally {
      await bus.stop();
    }
  });

  test("a boot fact drain of an account's Bella conversation drains it for the account", async () => {
    await resetIdentityLinksTable();
    Object.assign(IdentityService, { _instance: undefined });
    await linkTestAddress("+900", "acct-boot");
    const { distiller, internals } = setupDistiller();
    internals.conversations.findChatIds = mock(async () => ["bella:acct-boot", "signal:+901"]);
    const emitted: unknown[] = [];
    const ctx = {
      transact: async (work: (tx: unknown, emit: (...args: unknown[]) => void) => Promise<void>) =>
        work(undefined, (...args) => emitted.push(args)),
    } as unknown as TEventContext;

    await distiller.scheduleFactDrainForAllChats(ctx);

    expect(emitted).toEqual([
      [
        EEventType.MemoryFactsRefreshRequested,
        { ownerKey: "account:acct-boot" },
        "bella:acct-boot",
        "bella:acct-boot",
      ],
      [
        EEventType.MemoryFactsRefreshRequested,
        { ownerKey: "signal:+901" },
        "signal:+901",
        "signal:+901",
      ],
    ]);
    await resetIdentityLinksTable();
    Object.assign(IdentityService, { _instance: undefined });
  });

  test("a boot fact drain sweep never rejects when chat discovery fails", async () => {
    const { distiller, internals } = setupDistiller();
    internals.conversations.findChatIds = mock(async () => {
      throw new Error("turso unreachable");
    });

    await expect(
      distiller.scheduleFactDrainForAllChats({} as TEventContext),
    ).resolves.toBeUndefined();
  });
});
