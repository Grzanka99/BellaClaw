import { EEventType } from "@bellaclaw/database";
import {
  COMMAND_CATALOG,
  CONTACT_NAME_TAKEN,
  LINK_CODE_INVALID,
  LINK_CODE_OWN,
} from "@bellaclaw/shared";
import { CommandRejectedError } from "../events";
import type { TCommand } from "./types";

const USAGE =
  "Usage: !link me NAME to get a code for the person you call NAME, or !link CODE NAME to redeem a code from the person you call NAME.";

// NOTE: links are one-way: whoever hands out a code becomes reachable by its redeemer, who gets
// the contact; the generator gets none
export const linkCommand: TCommand = {
  entry: COMMAND_CATALOG.link,
  handler: async (chatId, args, ctx) => {
    const trimmed = args.trim();
    const separatorIndex = trimmed.search(/\s/);

    if (separatorIndex === -1) {
      return { text: USAGE, state: "failed", outcome: "usage" };
    }

    const first = trimmed.slice(0, separatorIndex);
    const name = trimmed.slice(separatorIndex + 1).trim();
    const options = { step: undefined, key: chatId, timeoutMs: undefined };

    if (first.toLowerCase() === "me") {
      const created = await ctx.request(
        EEventType.ContactCodeCreateRequested,
        { ownerKey: chatId, name },
        { ...options, outcome: EEventType.ContactCodeCreated },
      );
      const { code } = created.payload;

      return {
        confidential: `Your code: ${code}\nGive it to ${name}. They send "!link ${code} <their name for you>" to me. The code works once and expires in 10 minutes.`,
        state: "done",
        outcome: "code sent",
      };
    }

    try {
      const changed = await ctx.request(
        EEventType.ContactLinkRequested,
        { ownerKey: chatId, code: first, name },
        { ...options, outcome: EEventType.ContactsChanged },
      );

      return {
        text: `${changed.payload.contact.name} is now in your contacts.`,
        state: "done",
        outcome: "linked",
      };
    } catch (error) {
      if (error instanceof CommandRejectedError && error.errorCode === LINK_CODE_INVALID) {
        return {
          text: "That code is unknown, expired or already used. Ask for a new one.",
          state: "failed",
          outcome: "invalid code",
        };
      }

      if (error instanceof CommandRejectedError && error.errorCode === LINK_CODE_OWN) {
        return {
          text: "That is your own code. Give it to the other person; they redeem it.",
          state: "failed",
          outcome: "own code",
        };
      }

      if (error instanceof CommandRejectedError && error.errorCode === CONTACT_NAME_TAKEN) {
        return {
          text: `You already have another contact called ${name}. Redeem the code with a different name.`,
          state: "failed",
          outcome: "name taken",
        };
      }

      return { text: `Linking failed: ${String(error)}`, state: "failed", outcome: "failed" };
    }
  },
};
