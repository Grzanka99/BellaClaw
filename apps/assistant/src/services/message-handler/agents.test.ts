import { expect, mock, test } from "bun:test";
import {
  conversationsTable,
  EAgentIcon,
  EConversationKind,
  EEventType,
  listConversations,
  memoriesTable,
} from "@bellaclaw/database";
import { CONVERSATION_NOT_FOUND } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { EAiProvider } from "../ai/types";
import { DatabaseConnector } from "../database";
import { CommandRejectedError, EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { IdentityService } from "../identity";
import { resetServices } from "../internal-api/test-utils";
import { EMessagePlatform } from "../messaging/types";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { MessageHandler } from ".";

const OUTCOME = { step: undefined, key: undefined, timeoutMs: undefined };
const SONNET = {
  provider: EAiProvider.Openrouter,
  model: "anthropic/claude-sonnet-4.5",
  effort: "high",
} as const;

resetServices([EventBus, MessageHandler, IdentityService, SettingsService]);

// Conversation's commands on a fresh bus; the owner's Main model is gpt-5 at the model's default
// effort
async function start() {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  Object.assign(MessageHandler.instance, {
    llm: {
      resolveModel: mock(async () => ({
        model: { provider: "openrouter", id: "openai/gpt-5" },
      })),
    },
  });
  MessageHandler.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
}

function account(accountId: string) {
  return { conversationKey: `bella:${accountId}`, ownerKey: `account:${accountId}` };
}

async function createAgent(
  ownerKey: string,
  agent: { name: string; icon: EAgentIcon; instructions: string; model?: typeof SONNET },
) {
  const created = await testEventRequester.request(
    EEventType.AgentCreateRequested,
    { ownerKey, ...agent },
    { outcome: EEventType.ConversationCreated, ...OUTCOME },
  );
  return created.payload.conversationKey;
}

async function listed(accountId: string) {
  return (await listConversations(DatabaseConnector.instance.database, account(accountId))).map(
    (row) => ({
      conversationKey: row.conversationKey,
      kind: row.kind,
      title: row.title,
      agent: row.agent,
    }),
  );
}

test("a created agent is listed with its name, icon, instructions and the owner's Main model and effort", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const keys = account(accountId);
  const kuk = await createAgent(keys.ownerKey, {
    name: "Kuk",
    icon: EAgentIcon.BakeryDining,
    instructions: "No gluten.",
  });

  expect(kuk.startsWith(`agent:${accountId}:`)).toBe(true);
  expect(await listed(accountId)).toEqual([
    {
      conversationKey: keys.conversationKey,
      kind: EConversationKind.Bella,
      title: undefined,
      agent: undefined,
    },
    {
      conversationKey: kuk,
      kind: EConversationKind.Agent,
      title: "Kuk",
      agent: {
        icon: EAgentIcon.BakeryDining,
        instructions: "No gluten.",
        model: { provider: "openrouter", model: "openai/gpt-5", effort: undefined },
      },
    },
  ]);
});

test("an agent created with a model keeps that model", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  await createAgent(account(accountId).ownerKey, {
    name: "Coach",
    icon: EAgentIcon.FitnessCenter,
    instructions: "Plan my runs.",
    model: SONNET,
  });

  expect((await listed(accountId))[1]?.agent?.model).toEqual(SONNET);
});

test("an update changes the given settings and keeps the rest; another owner's update is rejected", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const { ownerKey } = account(accountId);
  const kuk = await createAgent(ownerKey, {
    name: "Kuk",
    icon: EAgentIcon.BakeryDining,
    instructions: "No gluten.",
  });

  await testEventRequester.request(
    EEventType.AgentUpdateRequested,
    { conversationKey: kuk, ownerKey, name: "Chef", model: SONNET },
    { outcome: EEventType.AgentUpdated, ...OUTCOME },
  );

  expect((await listed(accountId))[1]).toEqual({
    conversationKey: kuk,
    kind: EConversationKind.Agent,
    title: "Chef",
    agent: { icon: EAgentIcon.BakeryDining, instructions: "No gluten.", model: SONNET },
  });

  const foreign = testEventRequester.request(
    EEventType.AgentUpdateRequested,
    { conversationKey: kuk, ownerKey: `account:acct-${crypto.randomUUID()}`, name: "Mine" },
    { outcome: EEventType.AgentUpdated, ...OUTCOME },
  );

  await expect(foreign).rejects.toMatchObject({ errorCode: CONVERSATION_NOT_FOUND });
  expect((await listed(accountId))[1]?.title).toBe("Chef");
});

test("deleting an agent removes it and its history", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const { ownerKey } = account(accountId);
  const db = DatabaseConnector.instance.database;
  const kuk = await createAgent(ownerKey, {
    name: "Kuk",
    icon: EAgentIcon.BakeryDining,
    instructions: "No gluten.",
  });
  await db.insert(memoriesTable).values({
    chatId: kuk,
    channel: EMessagePlatform.App,
    kind: "message",
    author: "user",
    message: "What's for dinner?",
    createdAt: new Date(),
  });

  await testEventRequester.request(
    EEventType.ConversationDeleteRequested,
    { conversationKey: kuk, ownerKey },
    { outcome: EEventType.ConversationDeleted, ...OUTCOME },
  );

  expect((await listed(accountId)).map((row) => row.kind)).toEqual([EConversationKind.Bella]);
  expect(await db.select().from(memoriesTable).where(eq(memoriesTable.chatId, kuk))).toEqual([]);
  expect(
    await db.select().from(conversationsTable).where(eq(conversationsTable.conversationKey, kuk)),
  ).toEqual([]);
});

test("an agent's key resolves to its account as owner and the app as destination", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const kuk = IdentityService.instance.agentConversationKey(account(accountId).ownerKey);

  expect(await IdentityService.instance.resolve(kuk)).toEqual({
    conversationKey: kuk,
    ownerKey: account(accountId).ownerKey,
    destination: { channel: EMessagePlatform.App, address: accountId },
  });
});

test("a create with a blank name or an unknown icon is rejected and lists nothing", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const { ownerKey } = account(accountId);

  await expect(
    createAgent(ownerKey, { name: "  ", icon: EAgentIcon.Pets, instructions: "Walk the dog." }),
  ).rejects.toBeInstanceOf(CommandRejectedError);
  await expect(
    createAgent(ownerKey, {
      name: "Kuk",
      icon: "skillet" as EAgentIcon,
      instructions: "No gluten.",
    }),
  ).rejects.toBeInstanceOf(CommandRejectedError);
  await EventBus.instance.idle();
  expect((await listed(accountId)).map((row) => row.kind)).toEqual([EConversationKind.Bella]);
});
