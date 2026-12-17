import { bool, obj, opt, str } from "@earendil-works/pi-schema";
import { EmailService, type TMailAddress } from "../../../email";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import { requestSend, runEmailOperation } from "../email-tools";
import instructions from "./instructions.xml" with { type: "text" };

export const SReplyEmailArgs = obj({
  reference: str({ minLength: 1, description: "The reference of the mail to answer" }),
  text: str({ minLength: 1, description: "The reply's plain-text body" }),
  replyAll: opt(bool({ description: "true: also copy everyone else the mail went to" })),
});

export const replyEmail = defineTool({
  name: "reply-email",
  label: "Reply to email",
  description: "Reply to a mail of your mailbox, in its thread.",
  schema: SReplyEmailArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const mail = await runEmailOperation(() =>
      EmailService.instance.readMail(ownerKey, args.reference),
    );
    const own = (await EmailService.instance.mailbox(ownerKey))?.address.toLowerCase();
    const isOwn = ({ address }: TMailAddress) => address.toLowerCase() === own;
    let to = mail.replyTo;

    if (to.length === 0) {
      to = mail.from;
    }

    // NOTE: answering your own sent mail goes on to its recipients, as mail clients do
    if (to.length > 0 && to.every(isOwn)) {
      to = mail.to;
    }

    if (to.length === 0) {
      throw new ToolError(
        "no-recipient",
        "The mail names no sender to reply to; send a new mail with send-email to an address the user gives",
      );
    }

    const cc: TMailAddress[] = [];

    if (args.replyAll === true) {
      const taken = new Set(to.map(({ address }) => address.toLowerCase()));

      for (const recipient of [...mail.to, ...mail.cc]) {
        const key = recipient.address.toLowerCase();

        if (!isOwn(recipient) && !taken.has(key)) {
          taken.add(key);
          cc.push(recipient);
        }
      }
    }

    let subject = mail.subject ?? "";

    if (!/^re:/i.test(subject)) {
      subject = `Re: ${subject}`;
    }

    const references = [...mail.references];

    if (mail.messageId !== undefined) {
      references.push(mail.messageId);
    }

    return requestSend(context, {
      ownerKey,
      to,
      cc,
      subject,
      text: args.text,
      inReplyTo: mail.messageId,
      references,
    });
  },
});
