import { EEventType } from "@bellaclaw/database";
import { arr, int, obj, str } from "@earendil-works/pi-schema";
import { defineTool, requireChatId } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const SSetUpEmailArgs = obj({
  address: str({ format: "email", description: "Your mailbox's address" }),
  ownerAddresses: arr(str({ format: "email" }), {
    description: "The addresses the user sends mail from; empty when the user gave none",
  }),
  imapHost: str({ minLength: 1, pattern: "^\\S+$", description: "IMAP server host" }),
  imapPort: int({
    minimum: 1,
    maximum: 65_535,
    description: "IMAP port: 993 for TLS, 143 for STARTTLS",
  }),
  smtpHost: str({ minLength: 1, pattern: "^\\S+$", description: "SMTP server host" }),
  smtpPort: int({
    minimum: 1,
    maximum: 65_535,
    description: "SMTP port: 465 for TLS, 587 for STARTTLS",
  }),
  user: str({ minLength: 1, description: "Login for IMAP and SMTP, often the address" }),
});

export const setUpEmail = defineTool({
  name: "set-up-email",
  label: "Set up email",
  description: "Set up your own mailbox, or change its server, login or addresses.",
  schema: SSetUpEmailArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const changed = await context.events.request(
      EEventType.EmailMailboxSetRequested,
      { ownerKey, ...args },
      {
        outcome: EEventType.EmailMailboxChanged,
        step: undefined,
        key: ownerKey,
        timeoutMs: undefined,
      },
    );
    const {
      id: _id,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...mailbox
    } = changed.payload.mailbox;

    return mailbox;
  },
});
