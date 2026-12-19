import type { TOption } from "@bellaclaw/shared";
import MailComposer from "nodemailer/lib/mail-composer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import { smtpOptions, type TMailboxLogin } from "./login";
import { MailError, SEND_UNCERTAIN, type TMailAddress, withImap } from "./mail";

// the error nodemailer hands a callback
type TSmtpError = NonNullable<Parameters<Parameters<SMTPConnection["login"]>[1]>[0]>;

export type TOutgoingMail = {
  from: TMailAddress;
  to: TMailAddress[];
  cc: TMailAddress[];
  subject: string;
  text: string;
  inReplyTo: TOption<string>;
  references: string[];
};

// a mail composed once: the same bytes go to SMTP and to the Sent copy
export type TComposedMail = { messageId: string; raw: Buffer };

export async function composeMail(mail: TOutgoingMail): Promise<TComposedMail> {
  // NOTE: CRLF line ends throughout, as SMTP and the IMAP append of the Sent copy both expect
  const node = new MailComposer({ ...mail, date: new Date(), newline: "win" }).compile();

  return { messageId: node.messageId(), raw: await node.build() };
}

// a failure during the send itself: one the server answered, or one nodemailer found before it
// spoke to the server, is definite; any other (a lost connection, a timeout) leaves it unknown
// whether the server took the mail
function sendFailure(error: TSmtpError): Error {
  if (error.responseCode !== undefined || error.command === "API") {
    return error;
  }

  return new MailError(
    SEND_UNCERTAIN,
    `The connection failed while the mail was being sent, so it may or may not have gone out: ${error.message}`,
  );
}

// sends the mail once over SMTP, over TLS only, and returns the recipients the server refused
// while it took the mail for the others. A failure to connect or log in, or one the server
// answered, is definite; any other failure after the send began is SEND_UNCERTAIN
export async function sendMail(
  login: TMailboxLogin,
  envelope: { from: string; to: string[] },
  raw: Buffer,
): Promise<string[]> {
  const connection = new SMTPConnection(smtpOptions(login));
  // NOTE: nodemailer emits a connection's failure as an error event, and hands a failed command's
  // to its callback as well; each step rejects with whichever comes first
  let fail: (error: TSmtpError) => void = () => undefined;
  connection.on("error", (error: TSmtpError) => fail(error));
  let refused: string[];

  try {
    await new Promise<void>((resolve, reject) => {
      fail = reject;
      connection.connect(() => resolve());
    });
    await new Promise<void>((resolve, reject) => {
      fail = reject;
      connection.login({ user: login.user, pass: login.password }, (error) => {
        if (error !== null) {
          reject(error);
          return;
        }

        resolve();
      });
    });
    // NOTE: nodemailer answers without an error once the server took any recipient; the others
    // are in rejected
    refused = await new Promise<string[]>((resolve, reject) => {
      fail = (error) => reject(sendFailure(error));
      connection.send(envelope, raw, (error, info) => {
        if (error !== null) {
          reject(sendFailure(error));
          return;
        }

        resolve(info.rejected);
      });
    });
  } catch (error) {
    connection.close();
    throw error;
  }

  connection.quit();
  return refused;
}

// the Sent folder: the special-use \Sent one, else one named Sent, created when there is none
export async function saveSentCopy(login: TMailboxLogin, mail: TComposedMail): Promise<void> {
  await withImap(login, async (imap) => {
    const folders = await imap.list();
    const sent =
      folders.find((folder) => folder.specialUse === "\\Sent") ??
      folders.find((folder) => folder.name === "Sent");

    if (sent === undefined) {
      const created = await imap.mailboxCreate("Sent");
      await imap.append(created.path, mail.raw, ["\\Seen"]);
      return;
    }

    // NOTE: some providers save what their SMTP server sends; the copy goes in only when missing
    await imap.mailboxOpen(sent.path, { readOnly: true });
    const found = await imap.search({ header: { "message-id": mail.messageId } }, { uid: true });

    // NOTE: a refused search cannot rule out the provider's copy, so no copy is appended
    if (!Array.isArray(found)) {
      throw new Error(`The mail server refused the search of ${sent.path}`);
    }

    if (found.length > 0) {
      return;
    }

    await imap.append(sent.path, mail.raw, ["\\Seen"]);
  });
}
