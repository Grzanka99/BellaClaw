import { afterEach, beforeEach, expect, test } from "bun:test";
import { EEventType, EResearchState, eventsTable, researchRunsTable } from "@bellaclaw/database";
import { eq } from "drizzle-orm";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { testMessageOrigin } from "../events/test-utils";
import { EMessagePlatform } from "../messaging/types";
import { ResearchService } from "../research";
import { Commands } from ".";

beforeEach(async () => {
  await resetEventTables();
  Object.assign(Commands, { _instance: undefined });
  Object.assign(ResearchService, { _instance: undefined });
  Object.assign(EventBus, { _instance: undefined });
  Commands.instance.setup();
  ResearchService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
});

test("!stop with no running turn cancels the chat's research run", async () => {
  const chatId = `discord:${crypto.randomUUID()}`;
  await DatabaseConnector.instance.database.insert(researchRunsTable).values({
    id: crypto.randomUUID(),
    ownerKey: chatId,
    conversationKey: chatId,
    topic: "heat pumps",
    task: "Compare brands.",
    state: EResearchState.Running,
    steps: [],
    createdAt: new Date(),
    endedAt: null,
  });

  await EventBus.instance.publish({
    type: EEventType.MessageAuthorized,
    source: "test",
    key: chatId,
    trace: { turnId: "test:stop", chatId, platform: EMessagePlatform.Discord },
    payload: {
      ...testMessageOrigin(chatId, EMessagePlatform.Discord),
      content: "!stop",
      attachments: [],
      receivedAt: 1,
    },
    causationId: undefined,
    dedupeKey: undefined,
  });
  await EventBus.instance.idle();

  const runs = await DatabaseConnector.instance.database
    .select()
    .from(researchRunsTable)
    .where(eq(researchRunsTable.conversationKey, chatId));
  expect(runs.map((run) => run.state)).toEqual([EResearchState.Cancelled]);
  const replies = await DatabaseConnector.instance.database
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, EEventType.ReplyReady));
  expect(replies.map((reply) => reply.payload)).toEqual([
    expect.objectContaining({ text: "Stopped the research." }),
  ]);
});
