import { EAgentIcon, EEventType } from "@bellaclaw/database";
import { obj, oneOf, str } from "@earendil-works/pi-schema";
import { IdentityService } from "../../../identity";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const SCreateAssistantArgs = obj({
  name: str({ minLength: 1, pattern: "\\S", description: "The assistant's name" }),
  icon: oneOf(Object.values(EAgentIcon), { description: "The icon that fits what it is for" }),
  description: str({
    minLength: 1,
    pattern: "^[^\\r\\n]*\\S[^\\r\\n]*$",
    description: "One line of what the assistant is for",
  }),
  instructions: str({
    minLength: 1,
    pattern: "\\S",
    description: "Its instructions, in the second person",
  }),
});

export const createAssistant = defineTool({
  name: "create-assistant",
  label: "Create assistant",
  description:
    "Create a new assistant for the user, with its own chat in the app, its own instructions and the user's Main model.",
  schema: SCreateAssistantArgs,
  instructions,
  mode: "sequential",
  logSafe: ["icon"],
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);

    if (IdentityService.instance.accountIdOf(ownerKey) === undefined) {
      throw new ToolError(
        "assistants-need-app",
        "Assistants live in the BellaClaw app, and this chat is not linked to an app account. Nothing was created",
      );
    }

    await context.events.request(
      EEventType.AgentCreateRequested,
      {
        ownerKey,
        name: args.name,
        icon: args.icon,
        instructions: args.instructions,
        description: args.description,
      },
      {
        outcome: EEventType.ConversationCreated,
        step: undefined,
        key: ownerKey,
        timeoutMs: undefined,
      },
    );

    return { name: args.name, created: `${args.name} exists and has its own chat in the app` };
  },
});
