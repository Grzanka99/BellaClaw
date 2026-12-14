import { expect, mock, test } from "bun:test";
import { EAgentIcon, EEventType, listConversations } from "@bellaclaw/database";
import { DatabaseConnector } from "../../../database";
import { EventBus } from "../../../events";
import { testEventRequester } from "../../../events/test-utils";
import { IdentityService } from "../../../identity";
import { resetServices } from "../../../internal-api/test-utils";
import { MessageHandler } from "../../../message-handler";
import { SettingsService } from "../../../settings";
import { DefaultConfigRecord } from "../../../settings/schema";
import { EAiProvider } from "../../types";
import { updateAssistant } from ".";

resetServices([EventBus, MessageHandler, IdentityService, SettingsService]);

// Conversation's commands on a fresh bus, and an account with Kuk and Coach
async function start() {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  MessageHandler.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
  const accountId = `acct-${crypto.randomUUID()}`;
  const keys = { conversationKey: `bella:${accountId}`, ownerKey: `account:${accountId}` };
  const kuk = await create(keys.ownerKey, "Kuk", "You help the user cook gluten-free meals.");
  await create(keys.ownerKey, "Coach", "You plan the user's runs.");
  return { ...keys, kuk };
}

async function create(ownerKey: string, name: string, instructions: string) {
  const created = await testEventRequester.request(
    EEventType.AgentCreateRequested,
    {
      ownerKey,
      name,
      icon: EAgentIcon.Lightbulb,
      instructions,
      description: name,
      model: { provider: EAiProvider.Openrouter, model: "openai/gpt-5", effort: "high" },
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

function execute(keys: { conversationKey: string; ownerKey: string }, args: unknown) {
  return updateAssistant
    .createAgentTool({
      conversationKey: keys.conversationKey,
      ownerKey: keys.ownerKey,
      settings: DefaultConfigRecord,
      trace: { turnId: "test", chatId: undefined, platform: undefined },
      events: testEventRequester,
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", args);
}

async function instructionsOf(keys: { conversationKey: string; ownerKey: string }) {
  return (await listConversations(DatabaseConnector.instance.database, keys)).map(
    (row) => row.agent?.instructions,
  );
}

test("Bella changes an assistant's instructions, found by its name in any case", async () => {
  const keys = await start();

  const result = await execute(keys, {
    name: "kuk",
    instructions: "You help the user cook gluten-free meals, without nuts.",
  });

  expect(result.details).toEqual({
    name: "Kuk",
    updated: "Kuk's new instructions shape its next turn",
  });
  expect(await instructionsOf(keys)).toContain(
    "You help the user cook gluten-free meals, without nuts.",
  );
});

test("without instructions it returns the current ones and changes nothing", async () => {
  const keys = await start();
  const before = await instructionsOf(keys);

  const result = await execute(keys, { name: "Coach" });

  expect(result.details).toEqual({ name: "Coach", instructions: "You plan the user's runs." });
  expect(await instructionsOf(keys)).toEqual(before);
});

test("an unknown name is a tool error naming the assistants that exist", async () => {
  const keys = await start();

  const result = await execute(keys, { name: "Bella", instructions: "Be brief." });

  expect(result).toEqual({
    content: [{ type: "text", text: "No assistant is named Bella. The assistants: Kuk, Coach" }],
    details: { errorCode: "assistant-not-found" },
    isError: true,
  });
});

test("in its own chat an assistant changes itself, not an older one of the same name", async () => {
  const keys = await start();
  const own = await create(keys.ownerKey, "kuk", "You bake bread.");

  await execute(
    { conversationKey: own, ownerKey: keys.ownerKey },
    { name: "kuk", instructions: "You bake sourdough bread." },
  );

  const instructions = await instructionsOf(keys);
  expect(instructions).toContain("You bake sourdough bread.");
  expect(instructions).toContain("You help the user cook gluten-free meals.");
});

test("from Bella's chat a name two assistants share is refused and nothing changes", async () => {
  const keys = await start();
  await create(keys.ownerKey, "kuk", "You bake bread.");
  const before = await instructionsOf(keys);

  const result = await execute(keys, { name: "Kuk", instructions: "Be brief." });

  expect(result).toEqual({
    content: [
      {
        type: "text",
        text: "2 assistants are named Kuk. Ask the user to rename one in its settings.",
      },
    ],
    details: { errorCode: "assistant-name-shared" },
    isError: true,
  });
  expect(await instructionsOf(keys)).toEqual(before);
});
