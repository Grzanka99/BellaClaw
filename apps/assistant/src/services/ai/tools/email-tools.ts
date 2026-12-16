import { EEventType } from "@bellaclaw/database";
import {
  MailError,
  SEND_UNCERTAIN,
  type TMailAddress,
  type TMailPage,
  type TMailSummary,
} from "../../email";
import { CommandRejectedError, CommandTimeoutError } from "../../events";
import type { TEventPayloads } from "../../events/catalog";
import { ToolError, type TToolExecutionContext } from "./define-tool";

// mail tools list and search a page of this many mails unless the model asks for another size
export const DEFAULT_PAGE_SIZE = 20;

/**
 * Runs a mailbox read or command; its failures become tool errors with their stable code.
 */
export async function runEmailOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof MailError) {
      throw new ToolError(error.code, error.message);
    }

    if (error instanceof CommandRejectedError) {
      throw new ToolError(error.errorCode ?? error.code, error.message);
    }

    throw error;
  }
}

// "Name <address>", or the address alone
export function formatAddresses(addresses: TMailAddress[]): string {
  return addresses
    .map(({ name, address }) => {
      if (name === undefined) {
        return address;
      }

      return `${name} <${address}>`;
    })
    .join(", ");
}

function formatSummary(mail: TMailSummary) {
  return {
    reference: mail.reference,
    from: formatAddresses(mail.from),
    to: formatAddresses(mail.to),
    date: mail.date,
    subject: mail.subject,
    unread: mail.unread,
  };
}

export function formatPage(page: TMailPage, pageNumber: number) {
  return {
    folder: page.folder,
    total: page.total,
    page: pageNumber,
    mails: page.mails.map(formatSummary),
  };
}

/**
 * Asks the Email service to send a mail once. A request that times out may still be sent, so it
 * fails as SEND_UNCERTAIN, as a send the connection broke off does.
 */
export async function requestSend(
  context: TToolExecutionContext,
  mail: TEventPayloads[EEventType.EmailSendRequested],
) {
  const sent = await runEmailOperation(async () => {
    try {
      return await context.events.request(EEventType.EmailSendRequested, mail, {
        outcome: EEventType.EmailSent,
        step: undefined,
        key: mail.ownerKey,
        timeoutMs: undefined,
      });
    } catch (error) {
      if (error instanceof CommandTimeoutError) {
        throw new MailError(
          SEND_UNCERTAIN,
          "No answer came in time, so the mail may or may not have gone out",
        );
      }

      throw error;
    }
  });

  // NOTE: refused: the addresses the server would not take; the mail went to the others only
  return {
    sent: true,
    messageId: sent.payload.messageId,
    to: formatAddresses(mail.to),
    cc: formatAddresses(mail.cc),
    refused: sent.payload.refused.join(", "),
  };
}
