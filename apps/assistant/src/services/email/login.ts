import type { mailboxesTable } from "@bellaclaw/database";
import { logger, type TOption } from "@bellaclaw/shared";
import { ImapFlow, type StatusObject } from "imapflow";
import nodemailer from "nodemailer";

// the implicit-TLS ports; on any other port the connection must upgrade with STARTTLS
const IMAPS_PORT = 993;
const SMTPS_PORT = 465;
// the connection (DNS, TCP and TLS), greeting and idle-socket limits of every client, so the IMAP
// and SMTP checks together end well inside the 60 seconds !email-auth waits for its command
const TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 5_000, socketTimeout: 10_000 };
// the idle-socket limit of the IMAP connections the mail tools open: a search in a large folder
// can keep the server silent longer than the login check allows
const MAIL_SOCKET_TIMEOUT = 60_000;

export type TMailboxLogin = Pick<
  typeof mailboxesTable.$inferSelect,
  "imapHost" | "imapPort" | "smtpHost" | "smtpPort" | "user"
> & { password: string };

// the inbox as the login found it; uidNext: the UID the next mail will get
export type TInboxState = { uidValidity: number; uidNext: number };

export function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

// an IMAP client of the mailbox, over TLS only: implicit on 993, required STARTTLS elsewhere
export function imapClient(login: TMailboxLogin, socketTimeout = MAIL_SOCKET_TIMEOUT): ImapFlow {
  const secure = login.imapPort === IMAPS_PORT;
  const imap = new ImapFlow({
    host: login.imapHost,
    port: login.imapPort,
    secure,
    doSTARTTLS: !secure,
    auth: { user: login.user, pass: login.password },
    logger: false,
    ...TIMEOUTS,
    socketTimeout,
  });
  // an error after connect() is emitted; the pending command fails with it as well
  imap.on("error", (error) => logger.warning(`IMAP connection error: ${messageOf(error)}`));

  return imap;
}

// the SMTP options of the mailbox, over TLS only: implicit on 465, required STARTTLS elsewhere
export function smtpOptions(login: TMailboxLogin) {
  return {
    host: login.smtpHost,
    port: login.smtpPort,
    secure: login.smtpPort === SMTPS_PORT,
    requireTLS: true,
    ...TIMEOUTS,
  };
}

// the message of a login the server refused, with the server's own reason when it gave one
function refusedLogin(
  protocol: string,
  host: string,
  port: number,
  reason: TOption<string>,
): string {
  const message = `${protocol} server ${host}:${port} refused the login: the password or login name is probably wrong`;

  if (reason === undefined || reason === "") {
    return message;
  }

  return `${message}. The server said: ${reason}`;
}

// logs in over IMAP and SMTP, over TLS only, and reads the inbox's UIDVALIDITY and UIDNEXT.
// Throws an error that says which login failed and why
export async function checkLogin(login: TMailboxLogin): Promise<TInboxState> {
  const imap = imapClient(login, TIMEOUTS.socketTimeout);
  let status: StatusObject | false;

  try {
    await imap.connect();
    status = await imap.status("INBOX", { uidNext: true, uidValidity: true });
    await imap.logout();
  } catch (error) {
    imap.close();

    if (
      typeof error === "object" &&
      error !== null &&
      "authenticationFailed" in error &&
      error.authenticationFailed === true
    ) {
      let reason: TOption<string>;

      if ("responseText" in error && typeof error.responseText === "string") {
        reason = error.responseText;
      }

      throw new Error(refusedLogin("IMAP", login.imapHost, login.imapPort, reason));
    }

    throw new Error(
      `IMAP login to ${login.imapHost}:${login.imapPort} failed: ${messageOf(error)}`,
    );
  }

  if (status === false || status.uidNext === undefined || status.uidValidity === undefined) {
    throw new Error(
      `IMAP server ${login.imapHost} did not report the inbox's UIDNEXT and UIDVALIDITY`,
    );
  }

  const smtp = nodemailer.createTransport({
    ...smtpOptions(login),
    forceAuth: true,
    auth: { user: login.user, pass: login.password },
  });

  try {
    await smtp.verify();
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "EAUTH") {
      let reason: TOption<string>;

      if ("response" in error && typeof error.response === "string") {
        reason = error.response;
      }

      throw new Error(refusedLogin("SMTP", login.smtpHost, login.smtpPort, reason));
    }

    throw new Error(
      `SMTP login to ${login.smtpHost}:${login.smtpPort} failed: ${messageOf(error)}`,
    );
  } finally {
    smtp.close();
  }

  return { uidValidity: Number(status.uidValidity), uidNext: status.uidNext };
}
