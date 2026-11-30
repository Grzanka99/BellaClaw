import { EEventType } from "@bellaclaw/database";
import { CONTACT_NAME_TAKEN, CONTACT_NOT_FOUND } from "@bellaclaw/shared";
import { arr, obj, opt, str } from "@earendil-works/pi-schema";
import { CommandRejectedError } from "../../../events";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const SUpdateContactArgs = obj({
  contactId: str({ minLength: 1, description: "Contact id from <contacts>" }),
  name: opt(
    str({
      minLength: 1,
      maxLength: 100,
      pattern: "^[^\\r\\n]*\\S[^\\r\\n]*$",
      description: "New name",
    }),
  ),
  aliases: opt(
    arr(str({ minLength: 1, maxLength: 100, pattern: "^[^\\r\\n]*\\S[^\\r\\n]*$" }), {
      maxItems: 20,
      description: "Every alias the contact keeps; replaces the current ones",
    }),
  ),
});

export const updateContact = defineTool({
  name: "update-contact",
  label: "Update contact",
  description: "Rename one of the user's contacts or replace its aliases.",
  schema: SUpdateContactArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);

    if (args.name === undefined && args.aliases === undefined) {
      throw new ToolError("invalid-update", "Give a new name or aliases; nothing was changed");
    }

    try {
      const changed = await context.events.request(
        EEventType.ContactUpdateRequested,
        { ownerKey, contactId: args.contactId, name: args.name, aliases: args.aliases },
        {
          outcome: EEventType.ContactsChanged,
          step: undefined,
          key: ownerKey,
          timeoutMs: undefined,
        },
      );
      const { id, name, aliases } = changed.payload.contact;

      return { id, name, aliases };
    } catch (error) {
      if (
        error instanceof CommandRejectedError &&
        (error.errorCode === CONTACT_NOT_FOUND || error.errorCode === CONTACT_NAME_TAKEN)
      ) {
        throw new ToolError(error.errorCode, `${error.message}. Nothing was changed`);
      }

      throw error;
    }
  },
});
