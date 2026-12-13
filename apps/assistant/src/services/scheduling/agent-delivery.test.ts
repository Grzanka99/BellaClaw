import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import {
  contactsTable,
  cronEngineJobsTable,
  EAgentIcon,
  EEventType,
  listHistory,
} from "@bellaclaw/database";
import { eq } from "drizzle-orm";
import type { AgentHarness } from "../ai/agent-harness";
import { scheduleOnce } from "../ai/tools/schedule-once";
import { updateCronJob } from "../ai/tools/update-cron-job";
import { EAiProvider } from "../ai/types";
import { CronScheduler } from "../cron";
import { DatabaseConnector } from "../database";
import { resetCronEngineJobsTable } from "../database/test-utils";
import { EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { IdentityService } from "../identity";
import { resetServices } from "../internal-api/test-utils";
import { MessageHandler } from "../message-handler";
import { MessagingAdapter } from "../messaging";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { ScheduledDelivery } from "./delivery";

const database = () => DatabaseConnector.instance.database;

resetServices([
  EventBus,
  MessageHandler,
  MessagingAdapter,
  IdentityService,
  SettingsService,
  ScheduledDelivery,
  CronScheduler,
]);

let runScheduledTask: ReturnType<typeof mock<AgentHarness["runScheduledTask"]>>;

beforeEach(async () => {
  await resetCronEngineJobsTable();
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  runScheduledTask = mock<AgentHarness["runScheduledTask"]>(async () => ({
    text: "Your menu.",
    stopReason: "completed",
    iterations: 1,
    toolCallCount: 0,
  }));
  Object.assign(ScheduledDelivery.instance, {
    ai: { runScheduledTask },
    llm: { completeText: mock(async () => undefined) },
  });
  MessageHandler.instance.setup();
  MessagingAdapter.instance.setup();
  ScheduledDelivery.instance.setup();
  CronScheduler.instance.subscribe();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
});

afterEach(() => {
  CronScheduler.instance.destroy();
});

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
  return { ownerKey, bella: `bella:${accountId}`, kuk: created.payload.conversationKey };
}

// the context of a tool call made in the chat with conversationKey
function toolContext(ownerKey: string, conversationKey: string) {
  return {
    conversationKey,
    ownerKey,
    settings: DefaultConfigRecord,
    trace: { turnId: "test", chatId: undefined, platform: undefined },
    events: testEventRequester,
    verifySettings: mock(async () => undefined),
    runScheduledTask,
  };
}

// a schedule-once call made in the chat with conversationKey
function schedule(ownerKey: string, conversationKey: string, args: Record<string, unknown>) {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

  return scheduleOnce
    .createAgentTool(toolContext(ownerKey, conversationKey))
    .execute("call", { name: "menu", fireAt: tomorrow, ...args });
}

async function fireAll() {
  await database()
    .update(cronEngineJobsTable)
    .set({ nextRunAt: new Date(Date.now() - 1_000) });

  for (const job of await database().select().from(cronEngineJobsTable)) {
    await (CronScheduler.instance as unknown as { fire: (id: number) => Promise<void> }).fire(
      job.id,
    );
  }

  await EventBus.instance.idle();
}

async function texts(conversationKey: string) {
  return (await listHistory(database(), conversationKey, undefined, 50)).map((row) => row.text);
}

test("a reminder set in an agent's chat is delivered there and not in Bella's chat", async () => {
  const { ownerKey, bella, kuk } = await createAccount();

  await schedule(ownerKey, kuk, { reminderText: "Plan the menu." });
  await fireAll();

  expect(await texts(kuk)).toEqual(["Plan the menu."]);
  expect(await texts(bella)).toEqual([]);
});

test("a reminder set in Bella's chat is delivered there", async () => {
  const { ownerKey, bella, kuk } = await createAccount();

  await schedule(ownerKey, bella, { reminderText: "Plan the menu." });
  await fireAll();

  expect(await texts(bella)).toEqual(["Plan the menu."]);
  expect(await texts(kuk)).toEqual([]);
});

test("after the agent is deleted its reminder is delivered to Bella's chat", async () => {
  const { ownerKey, bella, kuk } = await createAccount();
  await schedule(ownerKey, kuk, { reminderText: "Plan the menu." });

  await testEventRequester.request(
    EEventType.ConversationDeleteRequested,
    { conversationKey: kuk, ownerKey },
    { outcome: EEventType.ConversationDeleted, step: undefined, key: kuk, timeoutMs: undefined },
  );
  await fireAll();

  expect(await texts(bella)).toEqual(["Plan the menu."]);
});

test("a reminder for a contact set in an agent's chat stores no target", async () => {
  const { ownerKey, kuk } = await createAccount();
  await database().delete(contactsTable);
  await database().insert(contactsTable).values({
    id: "contact-wika",
    ownerKey,
    targetOwnerKey: "signal:+200",
    name: "Wika",
    aliases: [],
    knownAs: "Cezary",
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await schedule(ownerKey, kuk, { reminderText: "Buy flowers.", recipient: "contact-wika" });

  expect(
    await database()
      .select({
        scope: cronEngineJobsTable.scope,
        target: cronEngineJobsTable.targetConversationKey,
      })
      .from(cronEngineJobsTable)
      .where(eq(cronEngineJobsTable.createdBy, ownerKey)),
  ).toEqual([{ scope: "signal:+200", target: null }]);
});

test("a task set in an agent's chat runs with the agent's block and is delivered there", async () => {
  const { ownerKey, kuk } = await createAccount();

  await schedule(ownerKey, kuk, { taskPrompt: "Plan a menu.", taskFallbackText: "No menu." });
  await fireAll();

  expect(runScheduledTask.mock.calls[0]?.[0].agent).toEqual({
    name: "Kuk",
    instructions: "No gluten.",
  });
  expect(await texts(kuk)).toEqual(["Your menu."]);
});

test("a reminder of an agent's chat changed from Bella's chat is still delivered to the agent's chat", async () => {
  const { ownerKey, bella, kuk } = await createAccount();
  await schedule(ownerKey, kuk, { reminderText: "Plan the menu." });
  const [job] = await database().select().from(cronEngineJobsTable);

  await updateCronJob
    .createAgentTool(toolContext(ownerKey, bella))
    .execute("call", { id: job?.id, reminderText: "Plan the dinner." });
  await fireAll();

  expect(await texts(kuk)).toEqual(["Plan the dinner."]);
  expect(await texts(bella)).toEqual([]);
});

test("a task previewed in an agent's chat runs with the agent's block", async () => {
  const { ownerKey, kuk } = await createAccount();
  const { previewCronJob } = await import("../ai/tools/preview-cron-job");

  await previewCronJob
    .createAgentTool(toolContext(ownerKey, kuk))
    .execute("call", { taskPrompt: "Plan a menu." });

  expect(runScheduledTask.mock.calls[0]?.[0].agent).toEqual({
    name: "Kuk",
    instructions: "No gluten.",
  });
});
