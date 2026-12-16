import { promises as dns } from "node:dns";
import { logger, type TOption } from "@bellaclaw/shared";
import { dkimVerify } from "mailauth";
import { parseHeaders } from "mailauth/lib/tools.js";
import { messageOf } from "./login";
import type { TMailAddress } from "./mail";

// what decides whether a mail whose From names one of the owner's addresses is the owner's
export type TCandidateMail = {
  // Bella's address and the owner's own addresses, as the mailbox row keeps them
  address: string;
  ownerAddresses: string[];
  // To and Cc as the IMAP server parsed them
  to: TMailAddress[];
  cc: TMailAddress[];
  // the whole message as it arrived
  source: Buffer;
};

// true when an Auto-Submitted field says anything but "no": an out-of-office answer, a bounce
export function isAutoSubmitted(headers: TOption<Buffer>): boolean {
  const unfolded = (headers?.toString("utf8") ?? "").replace(/\r?\n[ \t]+/g, " ");

  for (const [, value] of unfolded.matchAll(/^auto-submitted:(.*)$/gim)) {
    const keyword = (value ?? "").split(";")[0]?.trim().toLowerCase();

    if (keyword !== "no") {
      return true;
    }
  }

  return false;
}

// the header fields Bella reads from a task mail: who sent it, to whom, its subject, where to
// answer, when it was sent, and the disposition that can turn a single-part body into a named file
const READ_FIELDS = ["from", "to", "cc", "subject", "reply-to", "date", "content-disposition"];

/**
 * Why a mail whose From names one of the owner's addresses is not the owner's, or undefined when
 * it is: its one From address is the owner's; one DKIM signature of that address's domain or a
 * parent of it verifies and covers everything Bella reads, the whole body (no l= limit) and each of
 * From, To, Cc, Subject, Reply-To, Date and Content-Disposition, which appears at most once in the
 * header block and, when present, is in that signature's h= list; and Bella's address is in To or
 * Cc. A pass vouches only for what the signature lists, so text or a field added to a mail the
 * owner once sent anybody would otherwise pass.
 * The reason names nothing the sender wrote, since a forger writes all of it.
 */
export async function ownerMailRefusal(mail: TCandidateMail): Promise<TOption<string>> {
  const owners = mail.ownerAddresses.map((address) => address.toLowerCase());
  let verified: Awaited<ReturnType<typeof dkimVerify>>;

  try {
    verified = await dkimVerify(mail.source, {
      // NOTE: Bun returns each character-string of a TXT record as a record of its own, so a 2048-bit
      // key published as two strings reaches mailauth, which reads only the first record, cut in
      // half. Every Bun DNS API does this, so all strings for the key name are joined: a key name has
      // one record, and a name with several makes a text that is no key, which refuses the mail
      resolver: async (name) => [[(await dns.resolveTxt(name)).flat().join("")]],
    });
  } catch (error) {
    logger.warning(`DKIM verification failed: ${messageOf(error)}`);
    return "its DKIM signature could not be checked";
  }

  const [from] = verified.headerFrom;

  if (
    verified.fromFields !== 1 ||
    verified.headerFrom.length !== 1 ||
    from === undefined ||
    !owners.includes(from.toLowerCase())
  ) {
    return "its From field does not name exactly one sender, one of your addresses";
  }

  const domain = from.slice(from.lastIndexOf("@") + 1).toLowerCase();
  const own = verified.results.filter(({ signingDomain }) => {
    const signer = signingDomain?.toLowerCase();
    return signer !== undefined && (signer === domain || domain.endsWith(`.${signer}`));
  });

  const passing = own.filter(({ status }) => status.result === "pass");

  if (passing.length === 0) {
    const [failed] = own;

    if (failed === undefined) {
      return `it carries no DKIM signature of ${domain}, so it cannot be told apart from a forgery. Mail from an address whose provider does not sign it cannot give me tasks`;
    }

    return `its DKIM signature of ${failed.signingDomain} did not verify (${failed.status.result})`;
  }

  const whole = passing.filter(({ canonBodyLengthLimited }) => canonBodyLengthLimited === false);

  if (whole.length === 0) {
    return `its DKIM signature of ${domain} covers only part of its body, so the rest may have been added by anyone`;
  }

  // NOTE: counted in the header block mailauth verified, which may differ from what the IMAP server reports
  const text = mail.source.toString("binary");
  const { parsed } = parseHeaders(Buffer.from(text.slice(0, text.search(/\n\r?\n|$/)), "binary"));
  const present = READ_FIELDS.filter((field) => parsed.some(({ key }) => key === field));
  const covered = whole.some(({ signingHeaders }) => {
    const signed = (signingHeaders?.keys ?? "").split(":").map((key) => key.trim().toLowerCase());
    return present.every((field) => signed.includes(field));
  });

  if (
    !covered ||
    READ_FIELDS.some((field) => parsed.filter(({ key }) => key === field).length > 1)
  ) {
    return "one of the fields I read from it appears more than once or is not covered by its DKIM signature, so it may have been added by anyone";
  }

  const bella = mail.address.toLowerCase();

  if (![...mail.to, ...mail.cc].some(({ address }) => address.toLowerCase() === bella)) {
    return `it was not addressed to ${mail.address} in To or Cc`;
  }

  return undefined;
}
