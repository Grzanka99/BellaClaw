import { expect, mock, test } from "bun:test";
import { EAgentIcon, EConversationKind, listConversations } from "@bellaclaw/database";
import type { TGatewayStreamEvent } from "@bellaclaw/shared";
import { AppStream } from "../../../app-stream";
import { DatabaseConnector } from "../../../database";
import { EventBus } from "../../../events";
import { testEventRequester } from "../../../events/test-utils";
import { IdentityService } from "../../../identity";
import { resetServices } from "../../../internal-api/test-utils";
import { MessageHandler } from "../../../message-handler";
import { SettingsService } from "../../../settings";
import { DefaultConfigRecord } from "../../../settings/schema";
import { createAssistant } from ".";

resetServices([EventBus, MessageHandler, IdentityService, SettingsService, AppStream]);

const KUK = {
  name: "Kuk",
  icon: EAgentIcon.BakeryDining,
  description: "Gluten-free cooking",
  instructions: "You help the user cook gluten-free meals.",
};

// Conversation's commands on a fresh bus; the owner's Main model is gpt-5 at high effort;
// streamed: what an open app hears
async function start() {
  Object.assign(SettingsService, { _instance: { getAll: mock(async () => DefaultConfigRecord) } });
  Object.assign(MessageHandler.instance, {
    llm: {
      resolveModel: mock(async () => ({
        model: { provider: "openrouter", id: "openai/gpt-5", reasoning: true },
        effort: "high",
      })),
    },
  });
  const streamed: TGatewayStreamEvent[] = [];
  AppStream.instance.setup();
  AppStream.instance.listen((event) => streamed.push(event));
  MessageHandler.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
  return streamed;
}

function execute(ownerKey: string, args: unknown) {
  return createAssistant
    .createAgentTool({
      conversationKey: "bella:owner",
      ownerKey,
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

test("a created assistant is listed with the Main model, and an open app hears of it", async () => {
  const streamed = await start();
  const accountId = `acct-${crypto.randomUUID()}`;

  const result = await execute(`account:${accountId}`, KUK);
  await EventBus.instance.idle();

  expect(result.details).toEqual({
    name: "Kuk",
    created: "Kuk exists and has its own chat in the app",
  });
  const [, kuk] = await listConversations(DatabaseConnector.instance.database, {
    conversationKey: `bella:${accountId}`,
    ownerKey: `account:${accountId}`,
  });
  expect(kuk).toMatchObject({
    kind: EConversationKind.Agent,
    title: "Kuk",
    agent: {
      icon: EAgentIcon.BakeryDining,
      instructions: KUK.instructions,
      description: KUK.description,
      model: { provider: "openrouter", model: "openai/gpt-5", effort: "high" },
    },
  });
  expect(streamed).toContainEqual({
    type: "changed",
    accountId,
    conversationKey: kuk?.conversationKey ?? "",
    revision: 1,
    rewriteRevision: 0,
  });
});

test("an unlinked chat gets a tool error saying assistants need the app", async () => {
  await start();

  const result = await execute("signal:+100", KUK);

  expect(result).toEqual({
    content: [
      {
        type: "text",
        text: "Assistants live in the BellaClaw app, and this chat is not linked to an app account. Nothing was created",
      },
    ],
    details: { errorCode: "assistants-need-app" },
    isError: true,
  });
});
