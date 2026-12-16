import { arr, obj, opt, str } from "@earendil-works/pi-schema";
import { defineTool, requireChatId } from "../define-tool";
import { requestSend } from "../email-tools";
import instructions from "./instructions.xml" with { type: "text" };

export const SSendEmailArgs = obj({
  to: arr(str({ format: "email" }), { minItems: 1, description: "Recipient addresses" }),
  cc: opt(arr(str({ format: "email" }), { description: "Addresses to copy" })),
  subject: str({ description: "Subject line" }),
  text: str({ minLength: 1, description: "The mail's plain-text body" }),
});

export const sendEmail = defineTool({
  name: "send-email",
  label: "Send email",
  description: "Send a new mail from your mailbox.",
  schema: SSendEmailArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);

    return requestSend(context, {
      ownerKey,
      to: args.to.map((address) => ({ address })),
      cc: (args.cc ?? []).map((address) => ({ address })),
      subject: args.subject,
      text: args.text,
      inReplyTo: undefined,
      references: [],
    });
  },
});
