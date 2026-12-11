import { beforeEach, expect, mock, test } from "bun:test";
import {
  EAgentIcon,
  EEventType,
  EResearchState,
  eventsTable,
  listHistory,
  researchRunsTable,
} from "@bellaclaw/database";
import { gatewayAccountConversationResearchCancelPath } from "@bellaclaw/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { startResearch } from "../ai/tools/start-research";
import { EAiProvider } from "../ai/types";
import { DatabaseConnector } from "../database";
import { EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { IdentityService } from "../identity";
import { MessageHandler } from "../message-handler";
import { MessagingAdapter } from "../messaging";
import { ResearchService } from "../research";
import { EResearchErrorCode } from "../research/types";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { setupInternalApi } from ".";
import { internalRequest, resetServices } from "./test-utils";

resetServices([
  EventBus,
  IdentityService,
  ResearchService,
  MessageHandler,
  MessagingAdapter,
  SettingsService,
]);

beforeEach(async () => {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  Object.assign(ResearchService.instance, {
    ai: {
      runResearch: mock(async () => ({
        text: "Brand A wins.",
        iterations: 1,
        toolCallCount: 2,
        stopReason: "completed",
      })),
    },
  });
  setupInternalApi();
  ResearchService.instance.setup();
  MessageHandler.instance.setup();
  MessagingAdapter.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
});

// an account with one agent, Kuk
async function createAccount() {
  const accountId = `acct-${crypto.randomUUID()}`;
  const ownerKey = `account:${accountId}`;
  const created = await testEventRequester.request(
    EEventType.AgentCreateRequested,
    {
      ownerKey,
      name: "Kuk",
      icon: EAgentIcon.BakeryDining,
      instructions: "No gluten.",
      description: "Cooking without gluten.",
      model: { provider: EAiProvider.Openrouter, model: "openai/gpt-5", effort: "low" },
    },
    {
      outcome: EEventType.ConversationCreated,
      step: undefined,
      key: undefined,
      timeoutMs: undefined,
    },
  );
  return { accountId, ownerKey, bella: `bella:${accountId}`, kuk: created.payload.conversationKey };
}

async function texts(conversationKey: string) {
  return (
    await listHistory(DatabaseConnector.instance.database, conversationKey, undefined, 50)
  ).map((row) => row.text);
}

test("a research run started in an agent's chat posts its answer there and not in Bella's chat", async () => {
  const { ownerKey, bella, kuk } = await createAccount();

  await startResearch
    .createAgentTool({
      conversationKey: kuk,
      ownerKey,
      settings: DefaultConfigRecord,
      trace: { turnId: "test", chatId: undefined, platform: undefined },
      events: testEventRequester,
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", { topic: "heat pumps", task: "Compare brands." });
  await EventBus.instance.idle();

  expect(await texts(kuk)).toEqual(["Brand A wins."]);
  expect(await texts(bella)).toEqual([]);
  const changed = await DatabaseConnector.instance.database
    .select({ payload: eventsTable.payload })
    .from(eventsTable)
    .where(eq(eventsTable.type, EEventType.ResearchChanged));
  expect(changed.map(({ payload }) => payload)).toContainEqual(
    expect.objectContaining({ conversationKey: kuk }),
  );
});

async function cancel(accountId: string, conversationKey: string): Promise<[number, unknown]> {
  const response = await internalRequest(
    "POST",
    gatewayAccountConversationResearchCancelPath(accountId, conversationKey),
  );
  const answer: [number, unknown] = [response.status, await response.json()];
  await EventBus.instance.idle();
  return answer;
}

// a running research run of the conversation; its id
async function insertRun(ownerKey: string, conversationKey: string) {
  const runId = crypto.randomUUID();
  await DatabaseConnector.instance.database.insert(researchRunsTable).values({
    id: runId,
    ownerKey,
    conversationKey,
    topic: "heat pumps",
    task: "Compare brands.",
    state: EResearchState.Running,
    steps: [],
    createdAt: new Date(),
    endedAt: null,
  });
  return runId;
}

test("the app's cancel ends the Bella conversation's running research on its lane, with a notice in the chat; with nothing running it answers 409", async () => {
  const { accountId, ownerKey, bella: conversationKey } = await createAccount();
  const runId = await insertRun(ownerKey, conversationKey);
  const db = DatabaseConnector.instance.database;

  expect(await cancel(accountId, conversationKey)).toEqual([200, { runId }]);
  const [run] = await db.select().from(researchRunsTable).where(eq(researchRunsTable.id, runId));
  expect(run?.state).toBe(EResearchState.Cancelled);
  const events = await db
    .select({ type: eventsTable.type, key: eventsTable.key, payload: eventsTable.payload })
    .from(eventsTable)
    .where(
      and(
        eq(eventsTable.key, conversationKey),
        inArray(eventsTable.type, [
          EEventType.ResearchCancelRequested,
          EEventType.NoticeReady,
          EEventType.ResearchChanged,
        ]),
      ),
    )
    .orderBy(asc(eventsTable.seq));
  expect(events).toEqual([
    {
      type: EEventType.ResearchCancelRequested,
      key: conversationKey,
      payload: { ownerKey, conversationKey, notice: true },
    },
    {
      type: EEventType.NoticeReady,
      key: conversationKey,
      payload: { chatId: conversationKey, text: "The research on heat pumps was cancelled." },
    },
    {
      type: EEventType.ResearchChanged,
      key: conversationKey,
      payload: { ownerKey, conversationKey, runId },
    },
  ]);

  expect(await cancel(accountId, conversationKey)).toEqual([
    409,
    { error: expect.any(String), code: EResearchErrorCode.NotRunning },
  ]);
});

test("the app's cancel in an agent's chat ends that chat's research with a notice there, and leaves Bella's run running", async () => {
  const { accountId, ownerKey, bella, kuk } = await createAccount();
  const kukRun = await insertRun(ownerKey, kuk);
  const bellaRun = await insertRun(ownerKey, bella);

  expect(await cancel(accountId, kuk)).toEqual([200, { runId: kukRun }]);
  const runs = await DatabaseConnector.instance.database
    .select({ id: researchRunsTable.id, state: researchRunsTable.state })
    .from(researchRunsTable)
    .where(inArray(researchRunsTable.id, [kukRun, bellaRun]));
  expect(runs).toContainEqual({ id: kukRun, state: EResearchState.Cancelled });
  expect(runs).toContainEqual({ id: bellaRun, state: EResearchState.Running });
  expect(await texts(kuk)).toEqual(["The research on heat pumps was cancelled."]);
  expect(await texts(bella)).toEqual([]);
});

test("the app's cancel of another account's conversation answers 404 and cancels nothing", async () => {
  const alice = await createAccount();
  const bob = await createAccount();
  const runId = await insertRun(bob.ownerKey, bob.kuk);

  expect(await cancel(alice.accountId, bob.kuk)).toEqual([404, { error: "Not found" }]);
  const [run] = await DatabaseConnector.instance.database
    .select()
    .from(researchRunsTable)
    .where(eq(researchRunsTable.id, runId));
  expect(run?.state).toBe(EResearchState.Running);
});
