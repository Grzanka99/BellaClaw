import { EEventType } from "@bellaclaw/database";
import { COMMAND_CATALOG } from "@bellaclaw/shared";
import type { TCommand } from "./types";

// every answer is confidential: the command's text holds the password, so the history keeps only
// the command's name and outcome
export const emailAuthCommand: TCommand = {
  entry: COMMAND_CATALOG["email-auth"],
  carriesSecret: true,
  handler: async (chatId, args, ctx) => {
    const password = args.trim();

    if (password.length === 0) {
      return { confidential: "Usage: !email-auth PASSWORD", state: "failed", outcome: "usage" };
    }

    try {
      const changed = await ctx.request(
        EEventType.EmailAuthSaveRequested,
        { ownerKey: chatId, password },
        {
          outcome: EEventType.EmailMailboxChanged,
          step: undefined,
          key: chatId,
          timeoutMs: undefined,
        },
      );

      let confidential = `Logged in to ${changed.payload.mailbox.address} over IMAP and SMTP and saved the password.`;

      // with no owner address no mail passes as the owner's, so none becomes a task
      if (changed.payload.mailbox.ownerAddresses.length === 0) {
        confidential +=
          " Tell me which addresses you will write from, so I can take your mail as tasks.";
      }

      return {
        confidential,
        state: "done",
        outcome: "password saved",
      };
    } catch (error) {
      let message = String(error);

      if (error instanceof Error) {
        message = error.message;
      }

      return {
        confidential: `The password was not saved: ${message}`,
        state: "failed",
        outcome: "not saved",
      };
    }
  },
};
