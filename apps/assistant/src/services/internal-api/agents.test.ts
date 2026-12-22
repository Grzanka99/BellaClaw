import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { EAgentIcon, EConversationKind, listConversations, listHistory } from "@bellaclaw/database";
import {
  gatewayAccountAgentPath,
  gatewayAccountAgentsPath,
  gatewayAccountConversationMessagesPath,
  gatewayAccountConversationPath,
  gatewayAccountConversationsPath,
  type TGatewayStreamEvent,
} from "@bellaclaw/shared";
import { restoreEnv } from "../../lib/test-utils/env";
import type { AgentHarness } from "../ai/agent-harness";
import { AppStream } from "../app-stream";
import { AuthorizationService } from "../authorization";
import { Commands } from "../commands";
import { DatabaseConnector } from "../database";
import { EventBus } from "../events";
import { IdentityService } from "../identity";
import { FactDistiller } from "../memory/distill";
import { MessageHandler } from "../message-handler";
import { scriptedReply } from "../message-handler/test-utils";
import { MessagingAdapter } from "../messaging";
import { SettingsService } from "../settings";
import { DefaultConfigRecord } from "../settings/schema";
import { setupInternalApi } from ".";
import { internalRequest, resetServices } from "./test-utils";

const NOT_FOUND = { error: "Not found" };
const GPT = { provider: "openrouter", model: "openai/gpt-5", effort: "low" };
const KUK = {
  name: "Kuk",
  icon: "bakery_dining",
  instructions: "No gluten.",
  description: "Cooking without gluten.",
  model: GPT,
};

type TRunArgs = Parameters<AgentHarness["runMain"]>[0];

const previousOpenrouterKey = Bun.env.OPENROUTER_API_KEY;

resetServices([
  EventBus,
  MessageHandler,
  MessagingAdapter,
  Commands,
  AuthorizationService,
  IdentityService,
  SettingsService,
  FactDistiller,
  AppStream,
]);

beforeEach(() => {
  Bun.env.OPENROUTER_API_KEY = "openrouter-test-key";
});

afterEach(() => {
  restoreEnv("OPENROUTER_API_KEY", previousOpenrouterKey);
});

// the pipeline from the internal API to the registry and the transcript on a fresh bus, with a
// scripted model; streamed: what the app stream sent
async function start() {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  const runMain = mock(async (args: TRunArgs) => scriptedReply(args, `Reply to ${args.prompt}`));
  Object.assign(MessageHandler.instance, {
    ai: { runMain, runPlain: mock(), compactConversation: mock(async () => undefined) },
  });
  Object.assign(FactDistiller.instance, { distill: mock(async () => []) });
  const streamed: TGatewayStreamEvent[] = [];
  AppStream.instance.setup();
  AppStream.instance.listen((event) => streamed.push(event));
  MessageHandler.instance.setup();
  Commands.instance.setup();
  MessagingAdapter.instance.setup();
  FactDistiller.instance.setup();
  setupInternalApi();
  await IdentityService.instance.setup();
  await AuthorizationService.instance.setup();
  await EventBus.instance.start();
  return { runMain, streamed };
}

async function request(method: string, path: string, body?: unknown) {
  const response = await internalRequest(method, path, JSON.stringify(body));
  const answer: [number, unknown] = [response.status, await response.json()];
  await EventBus.instance.idle();
  return answer;
}

async function createAgent(accountId: string, body: unknown = KUK): Promise<string> {
  const [status, created] = await request("POST", gatewayAccountAgentsPath(accountId), body);
  expect(status).toBe(200);
  expect(created).toEqual({ conversationKey: expect.any(String), createdAt: expect.any(Number) });
  return (created as { conversationKey: string }).conversationKey;
}

function account(accountId: string) {
  return { conversationKey: `bella:${accountId}`, ownerKey: `account:${accountId}` };
}

async function listed(accountId: string) {
  return (await listConversations(DatabaseConnector.instance.database, account(accountId))).map(
    ({ conversationKey, kind, title, agent }) => ({ conversationKey, kind, title, agent }),
  );
}

test("the app creates an agent, finds it listed with its settings, changes it, chats in it and deletes it", async () => {
  const { runMain, streamed } = await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const agent = await createAgent(accountId, {
    ...KUK,
    name: "  Kuk  ",
    description: "  Cooking without gluten.  ",
    model: { ...GPT, effort: "high" },
  });

  expect(agent.startsWith(`agent:${accountId}:`)).toBe(true);
  expect(await listed(accountId)).toEqual([
    {
      conversationKey: account(accountId).conversationKey,
      kind: EConversationKind.Bella,
      title: undefined,
      agent: undefined,
    },
    {
      conversationKey: agent,
      kind: EConversationKind.Agent,
      title: "Kuk",
      agent: {
        icon: EAgentIcon.BakeryDining,
        instructions: "No gluten.",
        description: "Cooking without gluten.",
        model: { ...GPT, effort: "high" },
      },
    },
  ]);
  // an open app reads the list again
  expect(streamed).toContainEqual({
    type: "changed",
    accountId,
    conversationKey: agent,
    revision: 1,
    rewriteRevision: 0,
  });

  expect(
    await request("PUT", gatewayAccountAgentPath(accountId, agent), {
      name: "Chef",
      icon: "science",
      description: "Every meal.",
      model: GPT,
    }),
  ).toEqual([200, { conversationKey: agent }]);
  expect((await listed(accountId))[1]).toEqual({
    conversationKey: agent,
    kind: EConversationKind.Agent,
    title: "Chef",
    agent: {
      icon: EAgentIcon.Science,
      instructions: "No gluten.",
      description: "Every meal.",
      model: GPT,
    },
  });
  // an open app reads the list again
  expect(streamed).toContainEqual({
    type: "changed",
    accountId,
    conversationKey: agent,
    revision: 2,
    rewriteRevision: 0,
  });

  const messages = gatewayAccountConversationMessagesPath(accountId, agent);
  expect(await request("POST", messages, { clientMessageId: "m-1", text: "Dinner?" })).toEqual([
    200,
    { clientMessageId: "m-1" },
  ]);
  expect(runMain.mock.calls[0]?.[0].model?.model.id).toBe(GPT.model);
  expect(
    (await listHistory(DatabaseConnector.instance.database, agent, undefined, 50)).map(
      (row) => row.text,
    ),
  ).toEqual(["Dinner?", "Reply to Dinner?"]);
  // the agent's model runs; a send names none
  expect(
    await request("POST", messages, { clientMessageId: "m-2", text: "Hi", model: GPT }),
  ).toEqual([400, { error: "An agent's chat runs on the agent's model" }]);

  expect(await request("DELETE", gatewayAccountConversationPath(accountId, agent))).toEqual([
    200,
    { conversationKey: agent },
  ]);
  expect(streamed).toContainEqual({ type: "deleted", accountId, conversationKey: agent });
  expect((await listed(accountId)).map((row) => row.kind)).toEqual([EConversationKind.Bella]);
  expect(await request("PUT", gatewayAccountAgentPath(accountId, agent), { name: "X" })).toEqual([
    404,
    NOT_FOUND,
  ]);
});

test("an invalid agent is refused with 400 and changes nothing", async () => {
  await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const agent = await createAgent(accountId);
  const answers = [];

  for (const body of [
    { ...KUK, name: "  " },
    { ...KUK, instructions: "" },
    { ...KUK, description: " " },
    { ...KUK, description: "Cooking.\nBaking." },
    { name: "Kuk", icon: "bakery_dining", instructions: "No gluten." },
    { ...KUK, icon: "skillet" },
    { ...KUK, model: { ...GPT, model: "no-such-model" } },
    { ...KUK, model: { ...GPT, effort: "max" } },
  ]) {
    answers.push((await request("POST", gatewayAccountAgentsPath(accountId), body))[0]);
  }

  for (const body of [
    {},
    { name: "" },
    { icon: "skillet" },
    { description: "" },
    { description: "Cooking.\r\nBaking." },
  ]) {
    answers.push((await request("PUT", gatewayAccountAgentPath(accountId, agent), body))[0]);
  }

  expect(answers).toEqual(Array(13).fill(400));
  expect(
    await request("PUT", gatewayAccountAgentPath(accountId, agent), {
      model: { ...GPT, model: "no-such-model" },
    }),
  ).toEqual([400, { error: 'Model "no-such-model" is not available from provider "openrouter"' }]);
  expect((await listed(accountId)).slice(1)).toEqual([
    {
      conversationKey: agent,
      kind: EConversationKind.Agent,
      title: "Kuk",
      agent: {
        icon: EAgentIcon.BakeryDining,
        instructions: "No gluten.",
        description: "Cooking without gluten.",
        model: GPT,
      },
    },
  ]);
});

test("another account's agent, the Bella conversation and a plain chat are not found for a change", async () => {
  await start();
  const alice = `acct-${crypto.randomUUID()}`;
  const bob = `acct-${crypto.randomUUID()}`;
  const agent = await createAgent(alice);
  const [, plain] = await request("POST", gatewayAccountConversationsPath(bob));
  const plainKey = (plain as { conversationKey: string }).conversationKey;

  for (const [accountId, conversationKey] of [
    [bob, agent],
    [bob, account(bob).conversationKey],
    [bob, plainKey],
  ] as const) {
    expect(
      await request("PUT", gatewayAccountAgentPath(accountId, conversationKey), { name: "X" }),
    ).toEqual([404, NOT_FOUND]);
  }

  expect(await request("DELETE", gatewayAccountConversationPath(bob, agent))).toEqual([
    404,
    NOT_FOUND,
  ]);
  expect((await listed(alice))[1]?.title).toBe("Kuk");
});
