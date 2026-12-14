import { beforeEach, expect, mock, test } from "bun:test";
import {
  cronEngineJobsTable,
  ECronFinishedReason,
  ECronJobStatus,
  EEventType,
  listHistory,
} from "@bellaclaw/database";
import {
  gatewayAccountReminderDonePath,
  gatewayAccountReminderSnoozePath,
} from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { unscheduleCronJob } from "../ai/tools/unschedule-cron-job";
import { CronScheduler } from "../cron";
import { createOnce } from "../cron/test-utils";
import { DatabaseConnector } from "../database";
import { ESubscriptionMode, EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { IdentityService } from "../identity";
import { MessageHandler } from "../message-handler";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { setupInternalApi } from ".";
import { internalRequest, resetServices } from "./test-utils";

resetServices([EventBus, IdentityService, CronScheduler, MessageHandler, SettingsService]);

let fired: number[];

beforeEach(async () => {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  fired = [];
  EventBus.instance.subscribe({
    consumer: "test",
    type: EEventType.CronFired,
    mode: ESubscriptionMode.Live,
    backoffMs: [],
    handler: async (event) => {
      fired.push(event.payload.jobId);
    },
  });
  setupInternalApi();
  CronScheduler.instance.subscribe();
  MessageHandler.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
});

const database = () => DatabaseConnector.instance.database;

function createAccount() {
  const accountId = `acct-${crypto.randomUUID()}`;
  return { accountId, ownerKey: `account:${accountId}`, bella: `bella:${accountId}` };
}

// a nagging reminder of the owner, not fired yet
function createReminder(ownerKey: string, title = "Confirm your interview") {
  return createOnce({
    name: `reminder-${crypto.randomUUID()}`,
    scope: ownerKey,
    fireAt: new Date(Date.now() + 60_000),
    content: { kind: "text", text: "Reply to the interview email." },
    nagEveryMinutes: 120,
    title,
  });
}

// the interval has passed: the job is due and its timer fires it
async function fireDue(id: number) {
  await database()
    .update(cronEngineJobsTable)
    .set({ nextRunAt: new Date(Date.now() - 1_000) })
    .where(eq(cronEngineJobsTable.id, id));
  await (CronScheduler.instance as unknown as { fire: (id: number) => Promise<void> }).fire(id);
  await EventBus.instance.idle();
}

async function act(path: string): Promise<[number, unknown]> {
  const response = await internalRequest("POST", path);
  const answer: [number, unknown] = [response.status, await response.json()];
  await EventBus.instance.idle();
  return answer;
}

async function jobRow(id: number) {
  return database().select().from(cronEngineJobsTable).where(eq(cronEngineJobsTable.id, id)).get();
}

async function history(conversationKey: string) {
  return (await listHistory(database(), conversationKey, undefined, 50)).map((row) => ({
    kind: row.kind,
    channel: row.channel,
    text: row.text,
    reminderDone: row.reminderDone,
  }));
}

test("a snooze hides a due reminder until its next fire, which clears it", async () => {
  const { accountId, ownerKey } = createAccount();
  const job = await createReminder(ownerKey);

  expect(await act(gatewayAccountReminderSnoozePath(accountId, job.id))).toEqual([
    404,
    { error: "Not found" },
  ]);

  await fireDue(job.id);

  expect(await act(gatewayAccountReminderSnoozePath(accountId, job.id))).toEqual([
    200,
    { ok: true },
  ]);
  const snoozed = await jobRow(job.id);
  expect(snoozed?.snoozed).toBe(true);
  expect(snoozed?.status).toBe(ECronJobStatus.Active);

  await fireDue(job.id);

  expect((await jobRow(job.id))?.snoozed).toBe(false);
  expect(fired).toEqual([job.id, job.id]);
});

test("the app's done stops a due reminder with a receipt in its chat, and it fires no more", async () => {
  const { accountId, ownerKey, bella } = createAccount();
  const job = await createReminder(ownerKey);
  await fireDue(job.id);

  expect(await act(gatewayAccountReminderDonePath(accountId, job.id))).toEqual([200, { ok: true }]);

  const done = await jobRow(job.id);
  expect(done?.status).toBe(ECronJobStatus.Completed);
  expect(done?.finishedReason).toBe(ECronFinishedReason.Done);
  expect(await history(bella)).toEqual([
    {
      kind: "display",
      channel: "app",
      text: "Confirm your interview · done",
      reminderDone: { title: "Confirm your interview" },
    },
  ]);

  await fireDue(job.id);

  expect(fired).toEqual([job.id]);
  expect(await act(gatewayAccountReminderDonePath(accountId, job.id))).toEqual([
    404,
    { error: "Not found" },
  ]);
});

test("another account's reminder answers 404 and stays due", async () => {
  const alice = createAccount();
  const bob = createAccount();
  const job = await createReminder(alice.ownerKey);
  await fireDue(job.id);

  expect(await act(gatewayAccountReminderDonePath(bob.accountId, job.id))).toEqual([
    404,
    { error: "Not found" },
  ]);
  expect(await act(gatewayAccountReminderSnoozePath(bob.accountId, job.id))).toEqual([
    404,
    { error: "Not found" },
  ]);
  expect((await jobRow(job.id))?.status).toBe(ECronJobStatus.Active);
});

test("unscheduling with done in chat leaves a receipt; a plain cancel leaves none", async () => {
  const { ownerKey, bella } = createAccount();
  const paid = await createReminder(ownerKey, "Pay the rent");
  const forgotten = await createReminder(ownerKey, "Book the dentist");
  await fireDue(paid.id);
  await fireDue(forgotten.id);
  const tool = unscheduleCronJob.createAgentTool({
    conversationKey: bella,
    ownerKey,
    settings: DefaultConfigRecord,
    trace: { turnId: "test", chatId: undefined, platform: undefined },
    events: testEventRequester,
    verifySettings: mock(async () => undefined),
    runScheduledTask: mock(async () => {
      throw new Error("not used");
    }),
  });

  await tool.execute("call", { id: paid.id, done: true });
  await tool.execute("call", { id: forgotten.id });
  await EventBus.instance.idle();

  expect((await jobRow(paid.id))?.finishedReason).toBe(ECronFinishedReason.Done);
  expect((await jobRow(forgotten.id))?.finishedReason).toBe(ECronFinishedReason.Unscheduled);
  expect(await history(bella)).toEqual([
    expect.objectContaining({ reminderDone: { title: "Pay the rent" } }),
  ]);
});
