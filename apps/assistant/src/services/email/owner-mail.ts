import { logger, type TOption } from "@bellaclaw/shared";
import { dkimVerify } from "mailauth";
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
  // the raw Auto-Submitted header lines, as the IMAP server returned them
  headers: TOption<Buffer>;
  // the whole message as it arrived
  source: Buffer;
};

// true when an Auto-Submitted field says anything but "no": an out-of-office answer, a bounce
function isAutoSubmitted(headers: TOption<Buffer>): boolean {
  const unfolded = (headers?.toString("utf8") ?? "").replace(/\r?\n[ \t]+/g, " ");

  for (const [, value] of unfolded.matchAll(/^auto-submitted:(.*)$/gim)) {
    const keyword = (value ?? "").split(";")[0]?.trim().toLowerCase();

    if (keyword !== "no") {
      return true;
    }
  }

  return false;
}

/**
 * Why a mail whose From names one of the owner's addresses is not the owner's, or undefined when
 * it is: its one From address is the owner's, a DKIM signature of that address's domain or a
 * parent of it verifies, Bella's address is in To or Cc, and it was not sent automatically. The
 * reason names nothing the sender wrote, since a forger writes all of it.
 */
export async function ownerMailRefusal(mail: TCandidateMail): Promise<TOption<string>> {
  const owners = mail.ownerAddresses.map((address) => address.toLowerCase());
  let verified: Awaited<ReturnType<typeof dkimVerify>>;

  try {
    verified = await dkimVerify(mail.source);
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

  if (!own.some(({ status }) => status.result === "pass")) {
    const [failed] = own;

    if (failed === undefined) {
      return `it carries no DKIM signature of ${domain}, so it cannot be told apart from a forgery. Mail from an address whose provider does not sign it cannot give me tasks`;
    }

    return `its DKIM signature of ${failed.signingDomain} did not verify (${failed.status.result})`;
  }

  const bella = mail.address.toLowerCase();

  if (![...mail.to, ...mail.cc].some(({ address }) => address.toLowerCase() === bella)) {
    return `it was not addressed to ${mail.address} in To or Cc`;
  }

  if (isAutoSubmitted(mail.headers)) {
    return "it was sent automatically, as an out-of-office answer is";
  }

  return undefined;
}
