import { EEventType } from "@bellaclaw/database";
import { obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import type { TEventPayloads } from "../../../events/catalog";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import { runEmailOperation } from "../email-tools";
import instructions from "./instructions.xml" with { type: "text" };

export const SUpdateEmailContactArgs = obj({
  action: oneOf(["save", "delete"], {
    description: "save: add the person, or rename the one with this address; delete: remove them",
  }),
  address: str({ format: "email", description: "The person's email address" }),
  name: opt(
    str({
      minLength: 1,
      maxLength: 100,
      pattern: "^[^\\r\\n]*\\S[^\\r\\n]*$",
      description: "The person's name; required to save",
    }),
  ),
});

export const updateEmailContact = defineTool({
  name: "update-email-contact",
  label: "Update email contact",
  description: "Save a person's email address in your address book, or delete one.",
  schema: SUpdateEmailContactArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    let payload: TEventPayloads[EEventType.EmailContactUpdateRequested] = {
      ownerKey,
      op: "delete",
      address: args.address,
    };

    if (args.action === "save") {
      if (args.name === undefined) {
        throw new ToolError("invalid-update", "Give the person's name to save them");
      }

      payload = { ownerKey, op: "save", name: args.name, address: args.address };
    }

    const changed = await runEmailOperation(() =>
      context.events.request(EEventType.EmailContactUpdateRequested, payload, {
        outcome: EEventType.EmailContactsChanged,
        step: undefined,
        key: ownerKey,
        timeoutMs: undefined,
      }),
    );

    return { contacts: changed.payload.contacts };
  },
});
