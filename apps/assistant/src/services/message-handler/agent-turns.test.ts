import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import {
  EAgentIcon,
  EEventType,
  factsTable,
  listConversations,
  listHistory,
} from "@bellaclaw/database";
import { gatewayAccountConversationMessagesPath, type TOption } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { restoreEnv } from "../../lib/test-utils/env";
import type { AgentHarness } from "../ai/agent-harness";
import type { LlmClient } from "../ai/llm";
import { EAiProvider } from "../ai/types";
import { AuthorizationService } from "../authorization";
import { Commands } from "../commands";
import { ConversationStore } from "../conversation";
import { DatabaseConnector } from "../database";
import { EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { IdentityService } from "../identity";
import { setupInternalApi } from "../internal-api";
import { internalRequest, resetServices } from "../internal-api/test-utils";
import { FactDistiller } from "../memory/distill";
import { MessagingAdapter } from "../messaging";
import { SettingsService } from "../settings";
import { DefaultConfigRecord, EConfigKey } from "../settings/schema";
import { MessageHandler } from ".";
import { scriptedReply } from "./test-utils";

const GPT = { provider: EAiProvider.Openrouter, model: "openai/gpt-5", effort: "low" } as const;

type TRunArgs = Parameters<AgentHarness["runMain"]>[0];
type TCompleteTextArgs = Parameters<LlmClient["completeText"]>[0];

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
]);

beforeEach(() => {
  Bun.env.OPENROUTER_API_KEY = "openrouter-test-key";
});

afterEach(() => {
  restoreEnv("OPENROUTER_API_KEY", previousOpenrouterKey);
});

// the pipeline from the app's send to the transcript and Memory on a fresh bus, with a scripted
// model. Memory distils a fact from every user message it reads; completeText: the title writer's
// Utility call
async function start(
  runMain = mock(async (args: TRunArgs) => scriptedReply(args, `Reply to ${args.prompt}`)),
) {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  const completeText = mock(async (_args: TCompleteTextArgs): Promise<TOption<string>> => "Title");
  const runPlain = mock(async (args: TRunArgs) => scriptedReply(args, "Plain reply"));
  Object.assign(MessageHandler.instance, {
    ai: { runMain, runPlain, compactConversation: mock(async () => undefined) },
    llm: { completeText },
  });
  Object.assign(FactDistiller.instance, {
    distill: mock(async (window: { messages: { id: number; author: string }[] }) =>
      window.messages
        .filter((message) => message.author === "user")
        .map((message) => ({
          text: "The user lives in Krakow.",
          essential: true,
          sourceMessageId: message.id,
        })),
    ),
    embedding: {
      embedMany: mock(async (texts: string[]) => texts.map(() => Array(768).fill(0.1))),
    },
  });
  MessageHandler.instance.setup();
  Commands.instance.setup();
  MessagingAdapter.instance.setup();
  FactDistiller.instance.setup();
  setupInternalApi();
  await IdentityService.instance.setup();
  await AuthorizationService.instance.setup();
  await EventBus.instance.start();
  return { runMain, runPlain, completeText };
}

function account(accountId: string) {
  return { conversationKey: `bella:${accountId}`, ownerKey: `account:${accountId}` };
}

async function createAgent(ownerKey: string) {
  const created = await testEventRequester.request(
    EEventType.AgentCreateRequested,
    {
      ownerKey,
      name: "Kuk",
      icon: EAgentIcon.BakeryDining,
      instructions: "No gluten.",
      description: "Cooking without gluten.",
      model: GPT,
    },
    {
      outcome: EEventType.ConversationCreated,
      step: undefined,
      key: undefined,
      timeoutMs: undefined,
    },
  );
  return created.payload.conversationKey;
}

function post(accountId: string, conversationKey: string, clientMessageId: string, text: string) {
  return internalRequest(
    "POST",
    gatewayAccountConversationMessagesPath(accountId, conversationKey),
    JSON.stringify({ clientMessageId, text }),
  );
}

async function send(accountId: string, conversationKey: string, id: string, text: string) {
  expect((await post(accountId, conversationKey, id, text)).status).toBe(200);
  await EventBus.instance.idle();
}

function history(conversationKey: string) {
  return listHistory(DatabaseConnector.instance.database, conversationKey, undefined, 50);
}

test("a message to an agent runs Bella's turn with the agent's block and stored model, in its own history", async () => {
  const { runMain, runPlain } = await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const keys = account(accountId);
  const kuk = await createAgent(keys.ownerKey);

  await send(accountId, keys.conversationKey, "m-1", "Hi Bella");
  await send(accountId, kuk, "m-1", "Hi Kuk");
  await send(accountId, kuk, "m-2", "Dinner?");

  expect(runPlain).not.toHaveBeenCalled();
  const [bellaRun, firstRun, secondRun] = runMain.mock.calls.map(([args]) => args);
  expect(bellaRun?.agent).toBeUndefined();
  expect(firstRun?.agent).toEqual({ name: "Kuk", instructions: "No gluten." });
  expect([
    firstRun?.settings[EConfigKey.AiProvider],
    firstRun?.model?.model.id,
    firstRun?.model?.effort,
  ]).toEqual(["openrouter", GPT.model, "low"]);
  expect(secondRun?.conversation?.entries.map((entry) => entry.message.content)).toEqual([
    "Hi Kuk",
    [{ type: "text", text: "Reply to Hi Kuk" }],
  ]);
  expect((await history(kuk)).map((row) => row.text)).toEqual([
    "Hi Kuk",
    "Reply to Hi Kuk",
    "Dinner?",
    "Reply to Dinner?",
  ]);
  expect((await history(keys.conversationKey)).map((row) => row.text)).toEqual([
    "Hi Bella",
    "Reply to Hi Bella",
  ]);
});

test("an agent's chat is distilled into the shared facts, at turn end and at boot, and gets no written title", async () => {
  const { completeText } = await start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const keys = account(accountId);
  const kuk = await createAgent(keys.ownerKey);

  await send(accountId, kuk, "m-1", "I live in Krakow");

  expect(
    await DatabaseConnector.instance.database
      .select({ text: factsTable.text })
      .from(factsTable)
      .where(eq(factsTable.chatId, keys.ownerKey)),
  ).toEqual([{ text: "The user lives in Krakow." }]);
  expect(await ConversationStore.instance.findChatIds()).toContain(kuk);
  expect(completeText).not.toHaveBeenCalled();
  expect((await listConversations(DatabaseConnector.instance.database, keys))[1]?.title).toBe(
    "Kuk",
  );
});

test("!stop in an agent's chat stops that chat's turn and not Bella's", async () => {
  const started = new Map<string, PromiseWithResolvers<void>>();
  const aborted: string[] = [];
  const stopped = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const runMain = mock(async (args: TRunArgs) => {
    const key = args.conversationKey ?? "";
    args.signal?.addEventListener("abort", () => {
      aborted.push(key);
      stopped.resolve();
    });
    started.get(key)?.resolve();
    await Promise.race([
      release.promise,
      new Promise((resolve) => args.signal?.addEventListener("abort", resolve)),
    ]);
    return scriptedReply(args, `Reply to ${args.prompt}`);
  });
  await start(runMain);
  const accountId = `acct-${crypto.randomUUID()}`;
  const keys = account(accountId);
  const kuk = await createAgent(keys.ownerKey);
  started.set(keys.conversationKey, Promise.withResolvers<void>());
  started.set(kuk, Promise.withResolvers<void>());

  await post(accountId, keys.conversationKey, "m-1", "Long task");
  await post(accountId, kuk, "m-1", "Long task");
  await started.get(keys.conversationKey)?.promise;
  await started.get(kuk)?.promise;

  await post(accountId, kuk, "m-2", "!stop");
  await stopped.promise;
  expect(aborted).toEqual([kuk]);

  release.resolve();
  await EventBus.instance.idle();
  expect(aborted).toEqual([kuk]);
});
