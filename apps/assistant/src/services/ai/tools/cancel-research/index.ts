import { EEventType } from "@bellaclaw/database";
import { obj } from "@earendil-works/pi-schema";
import { CommandRejectedError } from "../../../events";
import { EResearchErrorCode } from "../../../research/types";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const cancelResearch = defineTool({
  name: "cancel-research",
  label: "Cancel research",
  description: "Cancel the research run running in this chat.",
  schema: obj({}, { description: "No arguments are required" }),
  instructions,
  mode: "sequential",
  logSafe: ["runId"],
  execute: async (context) => {
    const ownerKey = requireChatId(context.ownerKey);
    const conversationKey = requireChatId(context.conversationKey);

    try {
      const changed = await context.events.request(
        EEventType.ResearchCancelRequested,
        { ownerKey, conversationKey, notice: false },
        {
          outcome: EEventType.ResearchChanged,
          step: undefined,
          key: conversationKey,
          timeoutMs: undefined,
        },
      );

      return { runId: changed.payload.runId, cancelled: true };
    } catch (error) {
      if (
        error instanceof CommandRejectedError &&
        error.errorCode === EResearchErrorCode.NotRunning
      ) {
        throw new ToolError(error.errorCode, `${error.message} Nothing was cancelled`);
      }

      throw error;
    }
  },
});
