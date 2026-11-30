import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  contactsTable,
  cronEngineJobsTable,
  ECronJobStatus,
  EEventType,
} from "@bellaclaw/database";
import { asc, eq } from "drizzle-orm";
import { listCronJobs } from "../ai/tools/list-cron-jobs";
import { scheduleOnce } from "../ai/tools/schedule-once";
import { unscheduleCronJob } from "../ai/tools/unschedule-cron-job";
import { updateCronJob } from "../ai/tools/update-cron-job";
import { DatabaseConnector } from "../database";
import { resetCronEngineJobsTable, resetEventTables } from "../database/test-utils";
import { ESubscriptionMode, EventBus } from "../events";
import type { TCronFiredPayload } from "../events/catalog";
import { testEventRequester } from "../events/test-utils";
import { EMessagePlatform } from "../messaging/types";
import { DefaultConfigRecord } from "../settings/schema";
import { CronScheduler } from ".";
import { createOnce } from "./test-utils";

// Wiktoria keeps a contact for Cezary, who named her Wika in the code he gave her
const CEZARY = "signal:+100";
const WIKTORIA = "signal:+200";
const OLA = "signal:+300";
const DZIAD = "contact-dziad";

const database = () => DatabaseConnector.instance.database;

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

async function storeContact(
  id: string,
  ownerKey: string,
  targetOwnerKey: string,
  name: string,
  knownAs: string,
) {
  await database().insert(contactsTable).values({
    id,
    ownerKey,
    targetOwnerKey,
    name,
    aliases: [],
    knownAs,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function tomorrow(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

async function activeRows() {
  return database()
    .select({
      name: cronEngineJobsTable.name,
      scope: cronEngineJobsTable.scope,
      createdBy: cronEngineJobsTable.createdBy,
      createdByName: cronEngineJobsTable.createdByName,
      status: cronEngineJobsTable.status,
      contentBody: cronEngineJobsTable.contentBody,
    })
    .from(cronEngineJobsTable)
    .where(eq(cronEngineJobsTable.status, ECronJobStatus.Active))
    .orderBy(asc(cronEngineJobsTable.id));
}

describe("reminders for another person", () => {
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
    await storeContact(DZIAD, WIKTORIA, CEZARY, "Cezary", "Wika");
  });

  afterEach(async () => {
    CronScheduler.instance.destroy();
    await EventBus.instance.idle();
    await EventBus.instance.stop();
  });

  test("lands in the recipient's scope with the sender's name and fires for the recipient", async () => {
    const result = await scheduleOnce.createAgentTool(context(WIKTORIA)).execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      reminderText: "Kup Wice kwiaty.",
      recipient: DZIAD,
    });

    expect(result.details).toMatchObject({ recipient: "Cezary", scope: undefined });
    expect(await activeRows()).toEqual([
      {
        name: "kwiaty",
        scope: CEZARY,
        createdBy: WIKTORIA,
        createdByName: "Wika",
        status: ECronJobStatus.Active,
        contentBody: "Kup Wice kwiaty.",
      },
    ]);

    await database()
      .update(cronEngineJobsTable)
      .set({ nextRunAt: new Date(Date.now() - 1_000) });
    const [job] = await database().select().from(cronEngineJobsTable);
    await (CronScheduler.instance as unknown as { fire: (id: number) => Promise<void> }).fire(
      job?.id ?? 0,
    );
    await EventBus.instance.idle();

    expect(fired).toEqual([
      expect.objectContaining({
        scope: CEZARY,
        content: { kind: "text", text: "Kup Wice kwiaty." },
        createdByName: "Wika",
      }),
    ]);
  });

  test("keeps the sender's name after the recipient edits the text", async () => {
    await scheduleOnce.createAgentTool(context(WIKTORIA)).execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      reminderText: "Kup kwiaty.",
      recipient: DZIAD,
    });
    const [delegated] = await CronScheduler.instance.list(CEZARY);

    await updateCronJob
      .createAgentTool(context(CEZARY))
      .execute("call", { id: delegated?.id ?? 0, reminderText: "Kup róże." });
    await database()
      .update(cronEngineJobsTable)
      .set({ nextRunAt: new Date(Date.now() - 1_000) })
      .where(eq(cronEngineJobsTable.status, ECronJobStatus.Active));
    const [job] = await CronScheduler.instance.list(CEZARY);
    await (CronScheduler.instance as unknown as { fire: (id: number) => Promise<void> }).fire(
      job?.id ?? 0,
    );
    await EventBus.instance.idle();

    expect(fired).toEqual([
      expect.objectContaining({
        content: { kind: "text", text: "Kup róże." },
        createdByName: "Wika",
      }),
    ]);
  });

  test("rejects a recipient that is not the caller's contact", async () => {
    await storeContact("contact-ola", OLA, CEZARY, "Cezary", "Ola");

    const result = await scheduleOnce.createAgentTool(context(WIKTORIA)).execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      reminderText: "Kup kwiaty.",
      recipient: "contact-ola",
    });

    expect(result).toMatchObject({ isError: true, details: { errorCode: "contact-not-found" } });
    expect(await activeRows()).toEqual([]);
  });

  test("rejects a task or automations for another person", async () => {
    const result = await scheduleOnce.createAgentTool(context(WIKTORIA)).execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      taskPrompt: "Find a florist.",
      taskFallbackText: "Kup kwiaty.",
      recipient: DZIAD,
    });

    expect(result).toMatchObject({
      isError: true,
      details: { errorCode: "delegated-not-reminder" },
    });
    await expect(
      createOnce({
        name: "kwiaty",
        scope: CEZARY,
        createdBy: WIKTORIA,
        fireAt: new Date(Date.now() + 60_000),
        content: { kind: "automations" },
        automationIds: [1],
      }),
    ).rejects.toMatchObject({ errorCode: "delegated-not-reminder" });
    expect(await activeRows()).toEqual([]);
  });

  test("the sender lists, updates and cancels only the jobs they made", async () => {
    const own = await createOnce({
      name: "kwiaty",
      scope: CEZARY,
      fireAt: new Date(Date.now() + 60_000),
      content: { kind: "text", text: "Podlej kwiaty." },
    });
    const wika = scheduleOnce.createAgentTool(context(WIKTORIA));
    await wika.execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      reminderText: "Kup kwiaty.",
      recipient: DZIAD,
    });

    const listed = await listCronJobs.createAgentTool(context(WIKTORIA)).execute("call", {});
    expect(listed.details).toEqual([
      expect.objectContaining({ name: "kwiaty", recipient: "Cezary", from: undefined }),
    ]);
    const [delegated] = await CronScheduler.instance.list(WIKTORIA);
    const delegatedId = delegated?.id ?? 0;

    // the name the reminder was made with, not the contact's current one
    await database()
      .update(contactsTable)
      .set({ knownAs: "Wiktoria" })
      .where(eq(contactsTable.id, DZIAD));
    const recipientView = await listCronJobs.createAgentTool(context(CEZARY)).execute("call", {});
    expect(recipientView.details).toEqual([
      expect.objectContaining({ id: own.id, from: undefined, recipient: undefined }),
      expect.objectContaining({ id: delegatedId, from: "Wika", recipient: undefined }),
    ]);

    const denied = await unscheduleCronJob
      .createAgentTool(context(WIKTORIA))
      .execute("call", { id: own.id });
    expect(denied).toMatchObject({ isError: true, details: { errorCode: "job-not-found" } });

    const updated = await updateCronJob
      .createAgentTool(context(WIKTORIA))
      .execute("call", { id: delegatedId, reminderText: "Kup róże." });
    expect(updated.details).toMatchObject({ recipient: "Cezary", scope: undefined });

    expect(await activeRows()).toEqual([
      expect.objectContaining({ createdBy: CEZARY, contentBody: "Podlej kwiaty." }),
      expect.objectContaining({
        createdBy: WIKTORIA,
        createdByName: "Wika",
        contentBody: "Kup róże.",
      }),
    ]);

    const [replaced] = (await CronScheduler.instance.list(WIKTORIA)).filter(
      (job) => job.scope === CEZARY,
    );
    await unscheduleCronJob
      .createAgentTool(context(WIKTORIA))
      .execute("call", { id: replaced?.id ?? 0 });

    expect(await activeRows()).toEqual([
      expect.objectContaining({ createdBy: CEZARY, contentBody: "Podlej kwiaty." }),
    ]);
  });

  test("the recipient cancels a reminder made for them", async () => {
    await scheduleOnce.createAgentTool(context(WIKTORIA)).execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      reminderText: "Kup kwiaty.",
      recipient: DZIAD,
    });
    const [delegated] = await CronScheduler.instance.list(CEZARY);

    await unscheduleCronJob
      .createAgentTool(context(CEZARY))
      .execute("call", { id: delegated?.id ?? 0 });

    expect(await activeRows()).toEqual([]);
  });

  test("createdBy follows the sender's address to its account", async () => {
    await scheduleOnce.createAgentTool(context(WIKTORIA)).execute("call", {
      name: "kwiaty",
      fireAt: tomorrow(),
      reminderText: "Kup kwiaty.",
      recipient: DZIAD,
    });

    await EventBus.instance.publish({
      type: EEventType.IdentityLinkQuiet,
      source: "test",
      key: WIKTORIA,
      trace: { turnId: "test:link", chatId: WIKTORIA, platform: EMessagePlatform.Signal },
      payload: {
        accountId: "wiktoria",
        channel: EMessagePlatform.Signal,
        address: "+200",
        chatKey: WIKTORIA,
        conversationKey: "bella:wiktoria",
        ownerKey: "account:wiktoria",
      },
      causationId: undefined,
      dedupeKey: undefined,
    });
    await EventBus.instance.idle();

    expect(await activeRows()).toEqual([
      expect.objectContaining({ scope: CEZARY, createdBy: "account:wiktoria" }),
    ]);
  });
});
