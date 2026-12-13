import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { EEventType, EResearchState, eventsTable, researchRunsTable } from "@bellaclaw/database";
import { asc, eq } from "drizzle-orm";
import type { TAgentRunArgs, TAgentRunResult } from "../ai/agent-harness/types";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { CommandRejectedError, EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { ResearchService } from ".";
import { EResearchErrorCode } from "./types";

type TRunArgs = Omit<TAgentRunArgs, "name" | "parentToolCallId">;

function result(text: string | undefined): TAgentRunResult {
  return { text, iterations: 1, toolCallCount: 2, stopReason: "completed" };
}

async function eventsOf(type: EEventType) {
  return DatabaseConnector.instance.database
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, type))
    .orderBy(asc(eventsTable.seq));
}

async function runsOf(conversationKey: string) {
  return DatabaseConnector.instance.database
    .select()
    .from(researchRunsTable)
    .where(eq(researchRunsTable.conversationKey, conversationKey));
}

function start(conversationKey: string) {
  return testEventRequester.request(
    EEventType.ResearchStartRequested,
    { ownerKey: conversationKey, conversationKey, topic: "heat pumps", task: "Compare brands." },
    {
      outcome: EEventType.ResearchStarted,
      step: undefined,
      key: conversationKey,
      timeoutMs: 5_000,
    },
  );
}

function cancel(conversationKey: string, notice = false) {
  return testEventRequester.request(
    EEventType.ResearchCancelRequested,
    { ownerKey: conversationKey, conversationKey, notice },
    {
      outcome: EEventType.ResearchChanged,
      step: undefined,
      key: conversationKey,
      timeoutMs: 5_000,
    },
  );
}

describe("ResearchService", () => {
  // the shared test database: each test owns a fresh chat
  let chatId = "";
  let runResearch: ReturnType<typeof mock<(args: TRunArgs) => Promise<TAgentRunResult>>>;

  beforeEach(async () => {
    chatId = `signal:+${crypto.randomUUID()}`;
    await resetEventTables();
    Object.assign(EventBus, { _instance: undefined });
    Object.assign(ResearchService, { _instance: undefined });
    Object.assign(SettingsService, {
      _instance: { getAll: mock(async () => DefaultConfigRecord) },
    });
    runResearch = mock(async (_args: TRunArgs) => result("Brand A wins."));
    Object.assign(ResearchService.instance, { ai: { runResearch } });
    ResearchService.instance.setup();
    await EventBus.instance.start();
  });

  afterEach(async () => {
    await EventBus.instance.idle();
    await EventBus.instance.stop();
    Object.assign(SettingsService, { _instance: undefined });
    Object.assign(ResearchService, { _instance: undefined });
  });

  test("a second start is rejected while the chat's run is running", async () => {
    const { promise, resolve } = Promise.withResolvers<TAgentRunResult>();
    runResearch.mockImplementation(() => promise);

    await start(chatId);
    const second = await start(chatId).catch((error: unknown) => error);

    expect(second).toBeInstanceOf(CommandRejectedError);
    expect((second as CommandRejectedError).errorCode).toBe(EResearchErrorCode.Running);
    expect((await runsOf(chatId)).map((run) => run.state)).toEqual([EResearchState.Running]);

    resolve(result(undefined));
  });

  test("a run with an answer delivers it to the chat with a transcript and completes", async () => {
    runResearch.mockImplementation(async (args) => {
      args.onStep?.({
        stepId: "call-1",
        tool: "web_search",
        label: "Web search",
        detail: "heat pumps",
        result: undefined,
        state: "started",
        startedAt: 1,
        durationMs: undefined,
      });
      args.onStep?.({
        stepId: "call-1",
        tool: "web_search",
        label: "Web search",
        detail: "heat pumps",
        result: "8 results",
        state: "completed",
        startedAt: 1,
        durationMs: 5,
      });
      return result("Brand A wins.");
    });

    const started = await start(chatId);
    await EventBus.instance.idle();

    expect(started.key).toBe(`research|${started.payload.runId}`);
    expect(runResearch.mock.calls[0]?.[0].prompt).toContain("Compare brands.");
    const [run] = await runsOf(chatId);
    expect(run?.state).toBe(EResearchState.Completed);
    expect(run?.endedAt).not.toBeNull();
    expect(run?.steps).toEqual([
      {
        stepId: "call-1",
        tool: "web_search",
        label: "Web search",
        detail: "heat pumps",
        result: "8 results",
        state: "completed",
        startedAt: 1,
        durationMs: 5,
      },
    ]);
    const deliveries = await eventsOf(EEventType.DeliveryReady);
    expect(deliveries.map((event) => event.key)).toEqual([chatId]);
    expect(deliveries[0]?.payload).toMatchObject({
      chatId,
      text: "Brand A wins.",
      transcript: {
        text: "Brand A wins.",
        modelText: "[RESEARCH heat pumps]: Brand A wins.",
        researchRunId: started.payload.runId,
      },
    });
  });

  test("a run whose answer its tool budget forced ends cut short and still delivers it", async () => {
    runResearch.mockImplementation(async () => ({
      ...result("Brand A, from what was read."),
      stopReason: "iteration-limit",
    }));

    await start(chatId);
    await EventBus.instance.idle();

    expect((await runsOf(chatId))[0]?.state).toBe(EResearchState.CutShort);
    expect((await eventsOf(EEventType.DeliveryReady)).map((event) => event.payload)).toEqual([
      expect.objectContaining({ text: "Brand A, from what was read." }),
    ]);
  });

  test("a run stopped by the context window fails with the notice and delivers nothing", async () => {
    runResearch.mockImplementation(async () => ({
      ...result("This conversation got too large for the model to continue, so I stopped."),
      stopReason: "context-window",
    }));

    await start(chatId);
    await EventBus.instance.idle();

    expect((await runsOf(chatId))[0]?.state).toBe(EResearchState.Failed);
    expect((await eventsOf(EEventType.NoticeReady)).map((event) => event.payload)).toEqual([
      { chatId, text: "The research on heat pumps failed. Ask again to retry." },
    ]);
    expect(await eventsOf(EEventType.DeliveryReady)).toEqual([]);
  });

  test("a run without an answer fails and posts the failure notice", async () => {
    runResearch.mockImplementation(async () => result(undefined));

    await start(chatId);
    await EventBus.instance.idle();

    expect((await runsOf(chatId))[0]?.state).toBe(EResearchState.Failed);
    expect((await eventsOf(EEventType.NoticeReady)).map((event) => event.payload)).toEqual([
      { chatId, text: "The research on heat pumps failed. Ask again to retry." },
    ]);
    expect(await eventsOf(EEventType.DeliveryReady)).toEqual([]);
  });

  test("a cancel marks the run cancelled and aborts it, with no notice; its end delivers nothing", async () => {
    let signal: AbortSignal | undefined;
    const running = Promise.withResolvers<void>();
    runResearch.mockImplementation(async (args) => {
      signal = args.signal;
      running.resolve();
      await new Promise((resolve) => args.signal?.addEventListener("abort", resolve));
      return result("A partial answer.");
    });

    await start(chatId);
    await running.promise;
    await cancel(chatId);
    await EventBus.instance.idle();

    expect(signal?.aborted).toBe(true);
    expect((await runsOf(chatId))[0]?.state).toBe(EResearchState.Cancelled);
    expect(await eventsOf(EEventType.NoticeReady)).toEqual([]);
    expect(await eventsOf(EEventType.DeliveryReady)).toEqual([]);
  });

  test("deleting the chat aborts its run, deletes its research and posts nothing", async () => {
    let signal: AbortSignal | undefined;
    const running = Promise.withResolvers<void>();
    const aborted = Promise.withResolvers<void>();
    const { promise, resolve } = Promise.withResolvers<TAgentRunResult>();
    runResearch.mockImplementation(async (args) => {
      signal = args.signal;
      args.signal?.addEventListener("abort", () => aborted.resolve());
      running.resolve();
      return promise;
    });

    await start(chatId);
    await running.promise;
    await EventBus.instance.publish({
      type: EEventType.ConversationDeleted,
      source: "test",
      key: chatId,
      trace: { turnId: "test", chatId, platform: undefined },
      causationId: undefined,
      dedupeKey: undefined,
      payload: { conversationKey: chatId, ownerKey: chatId },
    });
    await aborted.promise;
    resolve(result("A partial answer."));
    await EventBus.instance.idle();

    expect(signal?.aborted).toBe(true);
    expect(await eventsOf(EEventType.NoticeReady)).toEqual([]);
    expect(await eventsOf(EEventType.DeliveryReady)).toEqual([]);
    expect(await runsOf(chatId)).toEqual([]);
  });

  test("a cancel from the app's pill also posts the cancel notice to the chat", async () => {
    const { promise, resolve } = Promise.withResolvers<TAgentRunResult>();
    runResearch.mockImplementation(() => promise);

    await start(chatId);
    await cancel(chatId, true);
    resolve(result("A partial answer."));
    await EventBus.instance.idle();

    expect((await runsOf(chatId))[0]?.state).toBe(EResearchState.Cancelled);
    const notices = await eventsOf(EEventType.NoticeReady);
    expect(notices.map((event) => [event.key, event.payload])).toEqual([
      [chatId, { chatId, text: "The research on heat pumps was cancelled." }],
    ]);
    expect(await eventsOf(EEventType.DeliveryReady)).toEqual([]);
  });

  test("a cancel with no running run is rejected", async () => {
    const rejected = await cancel(chatId).catch((error: unknown) => error);

    expect((rejected as CommandRejectedError).errorCode).toBe(EResearchErrorCode.NotRunning);
  });

  test("a redelivered research.started after its checkpoint marks the run interrupted", async () => {
    await EventBus.instance.stop();
    Object.assign(EventBus, { _instance: undefined });
    ResearchService.instance.setup();
    const runId = crypto.randomUUID();
    await DatabaseConnector.instance.database.insert(researchRunsTable).values({
      id: runId,
      ownerKey: chatId,
      conversationKey: chatId,
      topic: "heat pumps",
      task: "Compare brands.",
      state: EResearchState.Running,
      steps: [],
      createdAt: new Date(),
      endedAt: null,
    });
    const trace = { turnId: "test", chatId, platform: undefined };
    await EventBus.instance.publish({
      type: EEventType.ResearchStarted,
      source: "test",
      key: `research|${runId}`,
      trace,
      causationId: undefined,
      dedupeKey: undefined,
      payload: {
        runId,
        ownerKey: chatId,
        conversationKey: chatId,
        topic: "heat pumps",
        task: "Compare brands.",
      },
    });
    const [started] = await eventsOf(EEventType.ResearchStarted);
    if (started === undefined) {
      throw new Error("Expected research.started");
    }
    // the checkpoint an earlier attempt committed before it died
    await EventBus.instance.publish({
      type: EEventType.ResearchRunStarted,
      source: "research",
      key: started.key,
      trace,
      causationId: started.id,
      dedupeKey: `${started.id}:research:${EEventType.ResearchRunStarted}:`,
      payload: { runId },
    });

    await EventBus.instance.start();
    await EventBus.instance.idle();

    expect(runResearch).not.toHaveBeenCalled();
    expect((await runsOf(chatId))[0]?.state).toBe(EResearchState.Interrupted);
    expect((await eventsOf(EEventType.NoticeReady)).map((event) => event.payload)).toEqual([
      {
        chatId,
        text: "The research on heat pumps was interrupted. Ask again to redo it.",
      },
    ]);
  });
});
