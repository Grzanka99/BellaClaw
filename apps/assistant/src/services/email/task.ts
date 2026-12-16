import type { TDeliveryTranscript } from "../events/catalog";
import { formatAddresses, type TTaskMail } from "./mail";

// how the owner recognises the mail in the chat: its subject and when it was sent
function nameOf(mail: TTaskMail): string {
  const subject = mail.subject ?? "(no subject)";

  if (mail.date === undefined) {
    return `"${subject}"`;
  }

  return `"${subject}" (${mail.date})`;
}

// the task run's prompt: the whole mail, its headers and its text, the attachments listed; its
// images go to the run as image input. A mail that is one attachment is listed by size only: its
// name and type come from top-level headers no signature covers
export function taskPrompt(mail: TTaskMail): string {
  const lines = [
    `The user sent you this mail. Its reference is ${mail.reference}.`,
    "",
    "<mail>",
    `From: ${formatAddresses(mail.from)}`,
    `To: ${formatAddresses(mail.to)}`,
    `Cc: ${formatAddresses(mail.cc)}`,
    `Date: ${mail.date ?? ""}`,
    `Subject: ${mail.subject ?? ""}`,
  ];

  if (mail.attachments.length > 0) {
    const attachments = mail.attachments.map(({ name, type, size }) => {
      if (mail.rootAttachment) {
        return `an unnamed file (${size ?? "?"} bytes)`;
      }

      return `${name ?? "(unnamed)"} (${type}, ${size ?? "?"} bytes)`;
    });
    lines.push(`Attachments: ${attachments.join(", ")}`);
  }

  lines.push("", mail.text, "</mail>");
  return lines.join("\n");
}

// the run's text in the owner's main chat; the model reads the mail's reference with it, so a
// follow-up in the chat can reach the mail
export function taskDelivery(
  mail: TTaskMail,
  text: string,
  toolCallCount: number,
): TDeliveryTranscript {
  return {
    text,
    modelText: `[EMAIL TASK ${mail.reference}]: ${text}`,
    notice: `Email notice, not from the user: the user's mail ${mail.reference} to your mailbox was done at ${new Date().toISOString()} as a separate agent run that made ${toolCallCount} tool calls. The next assistant message is its result.`,
  };
}

// a run can act before its result is lost, so a retry may do an action twice
const CHECK_BEFORE_RETRY = "Some actions may already be done. Check before sending it again.";

export function interruptedTaskNotice(mail: TTaskMail): string {
  return `I was restarted while doing the task from your mail ${nameOf(mail)}, so its result is lost. ${CHECK_BEFORE_RETRY}`;
}

export function failedTaskNotice(mail: TTaskMail): string {
  return `The task from your mail ${nameOf(mail)} failed. ${CHECK_BEFORE_RETRY}`;
}
