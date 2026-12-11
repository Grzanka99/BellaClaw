import { EEventType } from "@bellaclaw/database";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { ConversationStore } from "../../../conversation";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const SUpdateAssistantArgs = obj({
  name: str({
    minLength: 1,
    description: "The assistant's name, as <bots> lists it, or your own name in your own chat",
  }),
  instructions: opt(
    str({
      minLength: 1,
      pattern: "\\S",
      description: "The complete new instructions; leave out to read the current ones",
    }),
  ),
});

export const updateAssistant = defineTool({
  name: "update-assistant",
  label: "Update assistant",
  description:
    "Replace the instructions of one of the user's assistants, or, without instructions, read its current ones.",
  schema: SUpdateAssistantArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const bots = await ConversationStore.instance.listAgents(ownerKey);
    const named = bots.filter(({ name }) => name.toLowerCase() === args.name.toLowerCase());
    let bot = named.find(({ conversationKey }) => conversationKey === context.conversationKey);

    if (bot === undefined && named.length > 1) {
      throw new ToolError(
        "assistant-name-shared",
        `${named.length} assistants are named ${args.name}. Ask the user to rename one in its settings.`,
      );
    }

    if (bot === undefined) {
      bot = named[0];
    }

    if (bot === undefined) {
      let existing = "There are none";

      if (bots.length > 0) {
        existing = `The assistants: ${bots.map(({ name }) => name).join(", ")}`;
      }

      throw new ToolError("assistant-not-found", `No assistant is named ${args.name}. ${existing}`);
    }

    if (args.instructions === undefined) {
      const stored = await ConversationStore.instance.findAgent(bot.conversationKey);

      return { name: bot.name, instructions: stored?.instructions };
    }

    await context.events.request(
      EEventType.AgentUpdateRequested,
      { conversationKey: bot.conversationKey, ownerKey, instructions: args.instructions },
      {
        outcome: EEventType.AgentUpdated,
        step: undefined,
        key: bot.conversationKey,
        timeoutMs: undefined,
      },
    );

    return {
      name: bot.name,
      updated: `${bot.name}'s new instructions shape its next turn`,
    };
  },
});
