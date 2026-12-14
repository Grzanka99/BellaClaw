import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appDevicesTable, EEventType, eventsTable } from "@bellaclaw/database";
import { eq } from "drizzle-orm";
import { AppChannel } from "../app";
import { AuthorizationService } from "../authorization";
import { DatabaseConnector } from "../database";
import { linkTestAddress, resetEventTables, resetIdentityLinksTable } from "../database/test-utils";
import { EventBus, type TEventDraft } from "../events";
import type { TEventPayloads } from "../events/catalog";
import { IdentityService } from "../identity";
import { MessagingAdapter } from "../messaging";
import { EMessagePlatform } from "../messaging/types";
import { Notices } from ".";

function draft<T extends EEventType>(
  type: T,
  key: string,
  payload: TEventPayloads[T],
): TEventDraft<T> {
  return {
    type,
    source: "test",
    key,
    trace: { turnId: "sys:test", chatId: undefined, platform: undefined },
    payload,
    causationId: undefined,
    dedupeKey: undefined,
  };
}

describe("Notices", () => {
  let bus: EventBus;
  let sendText: ReturnType<typeof mock>;

  beforeEach(async () => {
    await resetEventTables();
    Object.assign(EventBus, { _instance: undefined });
    Object.assign(MessagingAdapter, { _instance: undefined });
    Object.assign(Notices, { _instance: undefined });
    bus = EventBus.instance;
    sendText = mock(async () => undefined);
    MessagingAdapter.instance.registerTransport({
      platform: EMessagePlatform.Signal,
      sendText,
      fetchAttachment: async () => new Uint8Array(),
      deleteAttachment: async () => undefined,
    });
    MessagingAdapter.instance.setup();
    Notices.instance.setup();
    await bus.start();
  });

  afterEach(async () => {
    await bus.idle();
    await bus.stop();
  });

  test("mcp.auth.connected reaches the chat through notice.ready", async () => {
    await bus.publish(
      draft(EEventType.McpAuthConnected, "signal:+100", {
        chatId: "signal:+100",
        profileId: "documents",
      }),
    );
    await bus.idle();

    expect(sendText.mock.calls).toEqual([["+100", "Connected connector documents."]]);
  });

  test("ai.auth.login.needed fans out to every authorized chat", async () => {
    const authorized = spyOn(
      AuthorizationService.instance,
      "listAuthorizedChatIds",
    ).mockResolvedValue(["signal:+100", "signal:+200"]);

    try {
      await bus.publish(
        draft(EEventType.AiAuthLoginNeeded, "global", {
          problems: ["opencode-go: not connected. Run !ai-auth login opencode-go"],
        }),
      );
      await bus.idle();
    } finally {
      authorized.mockRestore();
    }

    const text = "AI login needed:\n- opencode-go: not connected. Run !ai-auth login opencode-go";
    expect(sendText.mock.calls).toEqual([
      ["+100", text],
      ["+200", text],
    ]);
    // each notice is on its chat's lane, not the cause's global one
    const notices = await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.NoticeReady));
    expect(notices.map((row) => row.key)).toEqual(["signal:+100", "signal:+200"]);
  });

  test("the updater's notices reach their chats in file-name order, once each", async () => {
    const directory = await mkdtemp(join(tmpdir(), "bellaclaw-notices-"));

    try {
      await mkdir(join(directory, "notices"));
      await Bun.write(
        join(directory, "notices", "0002.json"),
        JSON.stringify({
          source: "chat",
          chatId: "signal:+100",
          text: "Updated to abc1234",
          command: { runId: "run-1", name: "update", state: "done", outcome: "updated to abc1234" },
        }),
      );
      await Bun.write(
        join(directory, "notices", "0001.json"),
        JSON.stringify({
          source: "chat",
          chatId: "signal:+100",
          text: "Updating to abc1234",
          command: {
            runId: "run-1",
            name: "update",
            state: "running",
            outcome: "updating to abc1234",
          },
        }),
      );
      await Bun.write(
        join(directory, "notices", "0003.json"),
        JSON.stringify({
          source: "chat",
          chatId: "signal:+200",
          text: "Already up to date",
          command: { runId: "run-2", name: "update", state: "done", outcome: "already on abc1234" },
        }),
      );
      await Notices.instance.deliverUpdaterNotices(directory);
      await Notices.instance.deliverUpdaterNotices(directory);
      await bus.idle();

      expect(await readdir(join(directory, "notices"))).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }

    expect(sendText.mock.calls).toEqual([
      ["+100", "Updating to abc1234"],
      ["+100", "Updated to abc1234"],
      ["+200", "Already up to date"],
    ]);
    // each notice is a step of the !update run that asked for it
    const notices = await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.NoticeReady));
    expect(notices.map((row) => ({ key: row.key, payload: row.payload }))).toEqual([
      {
        key: "signal:+100",
        payload: {
          chatId: "signal:+100",
          text: "Updating to abc1234",
          command: {
            runId: "run-1",
            name: "update",
            state: "running",
            outcome: "updating to abc1234",
          },
        },
      },
      {
        key: "signal:+100",
        payload: {
          chatId: "signal:+100",
          text: "Updated to abc1234",
          command: { runId: "run-1", name: "update", state: "done", outcome: "updated to abc1234" },
        },
      },
      {
        key: "signal:+200",
        payload: {
          chatId: "signal:+200",
          text: "Already up to date",
          command: { runId: "run-2", name: "update", state: "done", outcome: "already on abc1234" },
        },
      },
    ]);
  });

  test("a global notice reaches an app-only account with a device and a linked account with a device in their Bella conversations, once each", async () => {
    await resetIdentityLinksTable();
    await linkTestAddress("+300", "acct-1");
    const device = { fcmToken: "token", publicKey: "key", authSecret: "secret" };
    await DatabaseConnector.instance.database.insert(appDevicesTable).values([
      { ...device, id: "device-1", accountId: "acct-1", registeredAt: new Date(1_000) },
      { ...device, id: "device-2", accountId: "acct-2", registeredAt: new Date(1_000) },
      { ...device, id: "device-3", accountId: "acct-2", registeredAt: new Date(1_000) },
    ]);
    Object.assign(IdentityService, { _instance: undefined });
    Object.assign(AppChannel, { _instance: undefined });
    const authorized = spyOn(
      AuthorizationService.instance,
      "listAuthorizedChatIds",
    ).mockResolvedValue(["signal:+300"]);

    try {
      await bus.publish(
        draft(EEventType.AiAuthLoginNeeded, "global", { problems: ["opencode-go: not connected"] }),
      );
      await bus.idle();
    } finally {
      authorized.mockRestore();
      await resetIdentityLinksTable();
      await DatabaseConnector.instance.database.delete(appDevicesTable);
      Object.assign(IdentityService, { _instance: undefined });
      Object.assign(AppChannel, { _instance: undefined });
    }

    const notices = await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.NoticeReady));
    expect(notices.map((row) => row.key)).toEqual(["bella:acct-1", "bella:acct-2"]);
  });

  test("login outcomes become chat notices", async () => {
    await bus.publish(
      draft(EEventType.AiAuthLoginCompleted, "signal:+100", {
        chatId: "signal:+100",
        providerId: "openai-codex",
        selected: true,
      }),
    );
    await bus.publish(
      draft(EEventType.AiAuthLoginFailed, "signal:+100", {
        chatId: "signal:+100",
        providerId: "opencode-go",
        error: "Error: denied",
      }),
    );
    await bus.idle();

    expect(sendText.mock.calls).toEqual([
      ["+100", "Connected openai-codex. It is now this chat's AI provider."],
      ["+100", "Login for opencode-go failed: Error: denied"],
    ]);
  });

  test("a notice to a linked account goes to its Bella conversation, on that conversation's lane", async () => {
    await resetIdentityLinksTable();
    await linkTestAddress("+300", "acct-1");
    Object.assign(IdentityService, { _instance: undefined });

    try {
      await bus.publish(
        draft(EEventType.AiAuthLoginFailed, "account:acct-1", {
          chatId: "account:acct-1",
          providerId: "opencode-go",
          error: "Error: denied",
        }),
      );
      await bus.idle();
    } finally {
      await resetIdentityLinksTable();
      Object.assign(IdentityService, { _instance: undefined });
    }

    expect(sendText.mock.calls).toEqual([["+300", "Login for opencode-go failed: Error: denied"]]);
    const notices = await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.NoticeReady));
    expect(notices.map((row) => ({ key: row.key, payload: row.payload }))).toEqual([
      { key: "bella:acct-1", payload: expect.objectContaining({ chatId: "bella:acct-1" }) },
    ]);
  });

  test("a dead event becomes a notice to its chat; loop-prone types and commands get none", async () => {
    for (const eventType of [
      EEventType.ReplyReady,
      EEventType.DeliveryReady,
      EEventType.NoticeReady,
      EEventType.EventDeadLettered,
      EEventType.SettingsUpdateRequested,
      EEventType.CronFired,
    ]) {
      await bus.publish({
        ...draft(EEventType.EventDeadLettered, "signal:+100|daily", {
          eventId: `dead-${eventType}`,
          eventType,
          consumer: "test",
          attempts: 3,
          error: "Error: boom",
        }),
        trace: { turnId: "cron:test", chatId: "signal:+100", platform: undefined },
      });
    }
    await bus.idle();

    expect(sendText.mock.calls).toEqual([
      ["+100", "Something I was doing failed and was dropped. Try again."],
    ]);
    // the notice runs on the chat's lane, not the dead event's
    const notices = await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.NoticeReady));
    expect(notices.map((row) => row.key)).toEqual(["signal:+100"]);
  });

  test("a dead event of no chat notifies every authorized chat", async () => {
    const authorized = spyOn(
      AuthorizationService.instance,
      "listAuthorizedChatIds",
    ).mockResolvedValue(["signal:+100", "signal:+200"]);

    try {
      await bus.publish(
        draft(EEventType.EventDeadLettered, "global", {
          eventId: "dead-app-started",
          eventType: EEventType.AppStarted,
          consumer: "test",
          attempts: 1,
          error: "Error: boom",
        }),
      );
      await bus.idle();
    } finally {
      authorized.mockRestore();
    }

    const text = "Something I was doing failed and was dropped. Try again.";
    expect(sendText.mock.calls).toEqual([
      ["+100", text],
      ["+200", text],
    ]);
  });
});
