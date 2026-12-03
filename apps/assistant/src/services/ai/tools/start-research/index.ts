import { EEventType } from "@bellaclaw/database";
import { obj, str } from "@earendil-works/pi-schema";
import { CommandRejectedError } from "../../../events";
import { EResearchErrorCode } from "../../../research/types";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const SStartResearchArgs = obj({
  topic: str({
    minLength: 1,
    maxLength: 100,
    description: "Short label the user sees, in the user's language",
  }),
  task: str({
    minLength: 1,
    description:
      "Full research brief: the question, what to compare or find, and every bit of conversation context the researcher needs; it sees no conversation",
  }),
});

export const startResearch = defineTool({
  name: "start-research",
  label: "Start research",
  description:
    "Start a background research run on a brief; its answer is posted to this chat when done.",
  schema: SStartResearchArgs,
  instructions,
  mode: "sequential",
  logSafe: ["runId"],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const conversationKey = requireChatId(context.conversationKey);

    try {
      const started = await context.events.request(
        EEventType.ResearchStartRequested,
        { ownerKey, conversationKey, topic: args.topic, task: args.task },
        {
          outcome: EEventType.ResearchStarted,
          step: undefined,
          key: conversationKey,
          timeoutMs: undefined,
        },
      );

      return { runId: started.payload.runId, topic: started.payload.topic };
    } catch (error) {
      if (error instanceof CommandRejectedError && error.errorCode === EResearchErrorCode.Running) {
        throw new ToolError(error.errorCode, `${error.message} Nothing was started`);
      }

      throw error;
    }
  },
});
