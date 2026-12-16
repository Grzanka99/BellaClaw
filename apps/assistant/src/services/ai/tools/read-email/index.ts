import { obj, str } from "@earendil-works/pi-schema";
import { EmailService } from "../../../email";
import { defineTool, requireChatId } from "../define-tool";
import { formatAddresses, runEmailOperation } from "../email-tools";
import instructions from "./instructions.xml" with { type: "text" };

export const SReadEmailArgs = obj({
  reference: str({
    minLength: 1,
    description: "A mail's reference from list-email or search-email",
  }),
});

export const readEmail = defineTool({
  name: "read-email",
  label: "Read email",
  description: "Read one mail of your mailbox: its headers, its text and its attachments.",
  schema: SReadEmailArgs,
  instructions,
  mode: "parallel",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const mail = await runEmailOperation(() =>
      EmailService.instance.readMail(ownerKey, args.reference),
    );

    return {
      reference: mail.reference,
      from: formatAddresses(mail.from),
      to: formatAddresses(mail.to),
      cc: formatAddresses(mail.cc),
      date: mail.date,
      subject: mail.subject,
      unread: mail.unread,
      text: mail.text,
      attachments: mail.attachments,
    };
  },
});
