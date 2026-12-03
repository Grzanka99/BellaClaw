import { EEventType } from "@bellaclaw/database";
import { COMMAND_CATALOG } from "@bellaclaw/shared";
import { CommandRejectedError } from "../events";
import { IdentityService } from "../identity";
import { MessageHandler } from "../message-handler";
import { EResearchErrorCode } from "../research/types";
import type { TCommand } from "./types";

// NOTE: the commands consumer has lanes of its own, so this runs while the chat's turn holds the
// conversation lane. The turn ends on its own once aborted; this only answers. With no turn
// running, it cancels the chat's research run
export const stopCommand: TCommand = {
  entry: COMMAND_CATALOG.stop,
  handler: async (ownerKey, _args, ctx) => {
    const conversationKey = await IdentityService.instance.conversationKeyOf(ownerKey);

    if (MessageHandler.instance.stop(conversationKey)) {
      return { text: "Stopped.", state: "done", outcome: "stopped" };
    }

    try {
      await ctx.request(
        EEventType.ResearchCancelRequested,
        { ownerKey, conversationKey, notice: false },
        {
          outcome: EEventType.ResearchChanged,
          step: undefined,
          key: conversationKey,
          timeoutMs: undefined,
        },
      );
    } catch (error) {
      if (
        error instanceof CommandRejectedError &&
        error.errorCode === EResearchErrorCode.NotRunning
      ) {
        return { text: "Nothing is running.", state: "done", outcome: "nothing running" };
      }

      return { text: `Stopping failed: ${String(error)}`, state: "failed", outcome: "failed" };
    }

    return { text: "Stopped the research.", state: "done", outcome: "research stopped" };
  },
};
