import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  contactsTable,
  cronEngineJobsTable,
  ECronFinishedReason,
  ECronJobStatus,
  EEventType,
} from "@bellaclaw/database";
import type { Cron } from "croner";
import { eq } from "drizzle-orm";
import { listCronJobs } from "../ai/tools/list-cron-jobs";
import { scheduleOnce } from "../ai/tools/schedule-once";
import { unscheduleCronJob } from "../ai/tools/unschedule-cron-job";
import { updateCronJob } from "../ai/tools/update-cron-job";
import { DatabaseConnector } from "../database";
import { resetCronEngineJobsTable, resetEventTables } from "../database/test-utils";
import { ESubscriptionMode, EventBus } from "../events";
import type { TCronFiredPayload } from "../events/catalog";
import { testEventRequester } from "../events/test-utils";
import { DefaultConfigRecord } from "../settings/schema";
import { CronScheduler } from ".";
import { createOnce } from "./test-utils";

const OWNER = "signal:+100";
const FRIEND = "signal:+200";

const database = () => DatabaseConnector.instance.database;

type TSchedulerInternals = {
  fire: (id: number) => Promise<void>;
  timers: Map<number, Cron>;
};

const internals = () => CronScheduler.instance as unknown as TSchedulerInternals;

function context(ownerKey: string) {
  return {
    conversationKey: ownerKey,
    ownerKey,
    settings: DefaultConfigRecord,
    trace: { turnId: "test", chatId: undefined, platform: undefined },
    events: testEventRequester,
    verifySettings: mock(async () => undefined),
    runScheduledTask: mock(async () => {
      throw new Error("not used");
    }),
  };
}

function tomorrow(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

async function jobRow(id: number) {
  return database().select().from(cronEngineJobsTable).where(eq(cronEngineJobsTable.id, id)).get();
}

// the interval has passed: the job is due and its timer fires it
async function fireDue(id: number) {
  await database()
    .update(cronEngineJobsTable)
    .set({ nextRunAt: new Date(Date.now() - 1_000) })
    .where(eq(cronEngineJobsTable.id, id));
  await internals().fire(id);
  await EventBus.instance.idle();
}

describe("nagging reminders", () => {
  let fired: TCronFiredPayload[];

  beforeEach(async () => {
    await resetCronEngineJobsTable();
    await resetEventTables();
    await database().delete(contactsTable);
    Object.assign(EventBus, { _instance: undefined });
    fired = [];
    EventBus.instance.subscribe({
      consumer: "test",
      type: EEventType.CronFired,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        fired.push(event.payload);
      },
    });
    CronScheduler.instance.subscribe();
    await EventBus.instance.start();
  });

  afterEach(async () => {
    CronScheduler.instance.destroy();
    await EventBus.instance.idle();
    await EventBus.instance.stop();
  });

  test("fires, stays active and fires again every interval until it is unscheduled", async () => {
    const scheduled = await scheduleOnce.createAgentTool(context(OWNER)).execute("call", {
      name: "pay-rent",
      fireAt: tomorrow(),
      reminderText: "Pay the rent. I will repeat this until you tell me it is done.",
      nagEveryMinutes: 30,
      title: "Pay the rent",
    });
    expect(scheduled.details).toMatchObject({ name: "pay-rent", nagEveryMinutes: 30 });
    const [job] = await CronScheduler.instance.list(OWNER);
    const id = job?.id ?? 0;

    await fireDue(id);

    const afterFirst = await jobRow(id);
    expect(fired).toEqual([expect.objectContaining({ jobId: id, nagEveryMinutes: 30 })]);
    expect(afterFirst?.status).toBe(ECronJobStatus.Active);
    expect(afterFirst?.lastRunAt).toBeInstanceOf(Date);
    expect(afterFirst?.nextRunAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60_000);
    expect(afterFirst?.nextRunAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
    expect(internals().timers.get(id)?.nextRun()?.getTime()).toBe(afterFirst?.nextRunAt.getTime());

    const listed = await listCronJobs.createAgentTool(context(OWNER)).execute("call", {});
    expect(listed.details).toMatchObject([{ id, name: "pay-rent", nagEveryMinutes: 30 }]);

    await fireDue(id);

    expect(fired).toHaveLength(2);
    expect((await jobRow(id))?.status).toBe(ECronJobStatus.Active);

    const cancelled = await unscheduleCronJob
      .createAgentTool(context(OWNER))
      .execute("call", { id });
    expect(cancelled.details).toMatchObject({ status: ECronJobStatus.Cancelled });
    expect(internals().timers.has(id)).toBe(false);

    await fireDue(id);

    const afterCancel = await jobRow(id);
    expect(fired).toHaveLength(2);
    expect(afterCancel?.status).toBe(ECronJobStatus.Cancelled);
    expect(afterCancel?.finishedReason).toBe(ECronFinishedReason.Unscheduled);
  });

  test("an update of the text keeps the interval and the title", async () => {
    await scheduleOnce.createAgentTool(context(OWNER)).execute("call", {
      name: "book-dentist",
      fireAt: tomorrow(),
      reminderText: "Book the dentist.",
      nagEveryMinutes: 60,
      title: "Book the dentist",
    });
    const [job] = await CronScheduler.instance.list(OWNER);

    const updated = await updateCronJob
      .createAgentTool(context(OWNER))
      .execute("call", { id: job?.id ?? 0, reminderText: "Book the dentist today." });

    expect(updated.details).toMatchObject({
      reminderText: "Book the dentist today.",
      nagEveryMinutes: 60,
      title: "Book the dentist",
    });
  });

  test("schedule-once rejects an interval without a title, on a task or on a reminder for a contact", async () => {
    await database().insert(contactsTable).values({
      id: "contact-friend",
      ownerKey: OWNER,
      targetOwnerKey: FRIEND,
      name: "Friend",
      aliases: [],
      knownAs: "Owner",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const tool = scheduleOnce.createAgentTool(context(OWNER));

    const task = await tool.execute("call", {
      name: "find-florist",
      fireAt: tomorrow(),
      taskPrompt: "Find a florist.",
      taskFallbackText: "Find a florist.",
      nagEveryMinutes: 60,
      title: "Find a florist",
    });
    const forContact = await tool.execute("call", {
      name: "flowers",
      fireAt: tomorrow(),
      reminderText: "Buy flowers.",
      recipient: "contact-friend",
      nagEveryMinutes: 60,
      title: "Buy flowers",
    });
    const untitled = await tool.execute("call", {
      name: "pay-rent",
      fireAt: tomorrow(),
      reminderText: "Pay the rent.",
      nagEveryMinutes: 60,
    });

    for (const result of [task, forContact]) {
      expect(result).toMatchObject({
        isError: true,
        details: { errorCode: "nag-not-own-reminder" },
        content: [{ text: expect.stringContaining("nagEveryMinutes is only for") }],
      });
    }
    await expect(
      createOnce({
        name: "bus",
        scope: OWNER,
        fireAt: new Date(Date.now() + 60_000),
        content: { kind: "automations" },
        automationIds: [1],
        nagEveryMinutes: 60,
        title: "Check the bus",
      }),
    ).rejects.toMatchObject({ errorCode: "nag-not-own-reminder" });
    expect(untitled).toMatchObject({ isError: true, details: { errorCode: "nag-without-title" } });
    expect(await CronScheduler.instance.list(OWNER)).toEqual([]);
  });
});
