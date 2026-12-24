import type { TOption } from "@bellaclaw/shared";
import type {
  FetchMessageObject,
  ImapFlow,
  MailboxObject,
  MessageAddressObject,
  MessageStructureObject,
  SearchObject,
} from "imapflow";
import { formatWebContent } from "../../lib/web";
import type { TImageBytes } from "../ai/agent-harness/types";
import { SUPPORTED_IMAGE_TYPES } from "../messaging/types";
import { imapClient, type TMailboxLogin } from "./login";

// the stable codes of a mail tool's failure
export const MAILBOX_NOT_CONNECTED = "mailbox-not-connected";
export const MAIL_NOT_FOUND = "mail-not-found";
export const FOLDER_NOT_FOUND = "folder-not-found";
export const SEND_UNCERTAIN = "send-uncertain";
export const EMAIL_CONTACT_NOT_FOUND = "email-contact-not-found";

// a failure of a mail read or command with a stable code
export class MailError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type TMailAddress = { name?: string; address: string };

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

// one mail of a list or a search; reference: mailboxId:folder:uidValidity:uid
export type TMailSummary = {
  reference: string;
  from: TMailAddress[];
  to: TMailAddress[];
  date: TOption<string>;
  subject: TOption<string>;
  unread: boolean;
};

// a page of a folder's mail, newest first; total: every mail of the folder or the search
export type TMailPage = { folder: string; total: number; mails: TMailSummary[] };

// what a person searches a folder by; since and before: YYYY-MM-DD, the day the mail arrived
export type TMailQuery = {
  from?: string;
  to?: string;
  subject?: string;
  text?: string;
  since?: string;
  before?: string;
  unread?: boolean;
};

// an attachment of a mail, images included; size: bytes, decoded
export type TMailAttachment = { name: TOption<string>; type: string; size: TOption<number> };

// a whole mail as a person reads it, with what a reply needs: its Message-ID, References and
// Reply-To
export type TMail = TMailSummary & {
  cc: TMailAddress[];
  replyTo: TMailAddress[];
  messageId: TOption<string>;
  references: string[];
  text: string;
  attachments: TMailAttachment[];
};

// a mail the owner sent as a task, with its images of SUPPORTED_IMAGE_TYPES, read for the run and
// stored nowhere; rootAttachment: the mail is not multipart and its one part is an attachment,
// described by top-level headers no signature covers
export type TTaskMail = TMail & { images: TImageBytes[]; rootAttachment: boolean };

// one text of a mail's body in its inline text/plain and text/html parts: the two versions of a
// multipart/alternative, or a text part outside one
type TMailText = { plain: MessageStructureObject[]; html: MessageStructureObject[] };

// the parts of a mail's body structure a reader needs: its texts, in order, and everything else
// that is a file
type TMailParts = { texts: TMailText[]; attachments: MessageStructureObject[] };

const SUMMARY_QUERY = { uid: true, envelope: true, flags: true };
const SEARCH_FIELDS: Array<"from" | "to" | "subject" | "text" | "since" | "before"> = [
  "from",
  "to",
  "subject",
  "text",
  "since",
  "before",
];

function notFound(reference: string): MailError {
  return new MailError(
    MAIL_NOT_FOUND,
    `No mail ${reference}: it was moved or deleted, or the mailbox changed. Search again by sender or subject`,
  );
}

export function addressesOf(list: TOption<MessageAddressObject[]>): TMailAddress[] {
  const addresses: TMailAddress[] = [];

  for (const { name, address } of list ?? []) {
    if (address === undefined || address.length === 0) {
      continue;
    }

    if (name === undefined || name.length === 0) {
      addresses.push({ address });
    } else {
      addresses.push({ name, address });
    }
  }

  return addresses;
}

function dateOf(value: TOption<Date | string>): TOption<string> {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return undefined;
    }

    return value.toISOString();
  }

  return value;
}

function summaryOf(
  mailboxId: string,
  folder: MailboxObject,
  message: FetchMessageObject,
): TMailSummary {
  const envelope = message.envelope;

  return {
    reference: `${mailboxId}:${folder.path}:${folder.uidValidity}:${message.uid}`,
    from: addressesOf(envelope?.from),
    to: addressesOf(envelope?.to),
    date: dateOf(envelope?.date),
    subject: envelope?.subject,
    unread: message.flags?.has("\\Seen") !== true,
  };
}

// walks a body structure: a forwarded mail (message/rfc822) is one attachment, not its parts;
// alternative: the text the parts of the multipart/alternative around the node are versions of
function collectParts(
  node: MessageStructureObject,
  parts: TMailParts,
  alternative: TOption<TMailText>,
): void {
  let text = alternative;

  if (node.childNodes !== undefined && node.type !== "message/rfc822") {
    if (text === undefined && node.type === "multipart/alternative") {
      text = { plain: [], html: [] };
      parts.texts.push(text);
    }

    for (const child of node.childNodes) {
      collectParts(child, parts, text);
    }
    return;
  }

  if (
    node.disposition === "attachment" ||
    (node.type !== "text/plain" && node.type !== "text/html")
  ) {
    parts.attachments.push(node);
    return;
  }

  if (text === undefined) {
    text = { plain: [], html: [] };
    parts.texts.push(text);
  }

  if (node.type === "text/plain") {
    text.plain.push(node);
  } else {
    text.html.push(node);
  }
}

function attachmentOf(node: MessageStructureObject): TMailAttachment {
  let size = node.size;

  if (size !== undefined && node.encoding?.toLowerCase() === "base64") {
    size = Math.floor((size * 3) / 4);
  }

  return {
    name: node.dispositionParameters?.filename ?? node.parameters?.name,
    type: node.type,
    size,
  };
}

// the References header's Message-IDs, in order
function referencesOf(headers: TOption<Buffer>): string[] {
  const unfolded = (headers?.toString("utf8") ?? "").replace(/\r?\n[ \t]+/g, " ");
  const line = /^references:(.*)$/im.exec(unfolded)?.[1] ?? "";

  return line.match(/<[^>]+>/g) ?? [];
}

// a body part's bytes, its transfer encoding decoded and a text part converted to UTF-8; a
// single-part mail's body is part 1
async function downloadPart(imap: ImapFlow, uid: number, node: MessageStructureObject) {
  const { content } = await imap.download(String(uid), node.part ?? "1", { uid: true });

  if (content === undefined) {
    return Buffer.alloc(0);
  }

  return Buffer.concat(await content.toArray());
}

// a text of a mail as a person reads it: its plain version, or its HTML as Markdown when the
// plain one is blank
async function readText(imap: ImapFlow, uid: number, text: TMailText): Promise<string> {
  const plain: string[] = [];

  for (const node of text.plain) {
    plain.push((await downloadPart(imap, uid, node)).toString("utf8"));
  }

  if (plain.join("").trim() !== "") {
    return plain.join("\n\n");
  }

  const html: string[] = [];

  for (const node of text.html) {
    const source = (await downloadPart(imap, uid, node)).toString("utf8");
    html.push(await formatWebContent({ html: source, format: "markdown" }));
  }

  return html.join("\n\n");
}

// one IMAP connection for the work, logged out afterwards and closed on a failure
export async function withImap<T>(login: TMailboxLogin, work: (imap: ImapFlow) => Promise<T>) {
  const imap = imapClient(login);
  let result: T;

  try {
    await imap.connect();
    result = await work(imap);
  } catch (error) {
    imap.close();
    throw error;
  }

  await imap.logout();
  return result;
}

// opens the folder read-only, so nothing read is marked read; INBOX in any case
async function openFolder(imap: ImapFlow, folder: string): Promise<TOption<MailboxObject>> {
  const folders = await imap.list();
  const listed =
    folders.find((entry) => entry.path === folder) ??
    folders.find((entry) => entry.path.toLowerCase() === folder.toLowerCase());

  if (listed === undefined) {
    return undefined;
  }

  return imap.mailboxOpen(listed.path, { readOnly: true });
}

// opens the folder read-only, or fails with the folders there are
async function requireFolder(imap: ImapFlow, folder: string): Promise<MailboxObject> {
  const opened = await openFolder(imap, folder);

  if (opened !== undefined) {
    return opened;
  }

  const folders = (await imap.list()).map(({ path, specialUse }) => {
    if (specialUse === undefined) {
      return path;
    }

    return `${path} (${specialUse})`;
  });

  throw new MailError(
    FOLDER_NOT_FOUND,
    `No folder "${folder}". The folders are: ${folders.join(", ")}`,
  );
}

// a page of the folder's mail, newest first; page 1 is the newest
export function listMail(
  login: TMailboxLogin,
  mailboxId: string,
  folder: string,
  page: number,
  pageSize: number,
): Promise<TMailPage> {
  return withImap(login, async (imap) => {
    const opened = await requireFolder(imap, folder);
    const total = opened.exists;
    const last = total - (page - 1) * pageSize;

    if (last < 1) {
      return { folder: opened.path, total, mails: [] };
    }

    const first = Math.max(1, last - pageSize + 1);
    const messages = await imap.fetchAll(`${first}:${last}`, SUMMARY_QUERY);

    return {
      folder: opened.path,
      total,
      mails: messages
        .sort((a, b) => b.seq - a.seq)
        .map((message) => summaryOf(mailboxId, opened, message)),
    };
  });
}

// a page of the folder's mail that matches every given field, newest first
export function searchMail(
  login: TMailboxLogin,
  mailboxId: string,
  folder: string,
  query: TMailQuery,
  page: number,
  pageSize: number,
): Promise<TMailPage> {
  return withImap(login, async (imap) => {
    const opened = await requireFolder(imap, folder);
    const search: SearchObject = { all: true };

    for (const key of SEARCH_FIELDS) {
      if (query[key] !== undefined) {
        search[key] = query[key];
      }
    }

    if (query.unread !== undefined) {
      search.seen = !query.unread;
    }

    const found = await imap.search(search, { uid: true });

    // NOTE: imapflow answers false when the server refused the search, [] when nothing matched
    if (!Array.isArray(found)) {
      throw new Error(`The mail server refused the search of ${opened.path}`);
    }

    const uids = found.sort((a, b) => b - a);

    const pageUids = uids.slice((page - 1) * pageSize, page * pageSize);

    if (pageUids.length === 0) {
      return { folder: opened.path, total: uids.length, mails: [] };
    }

    const messages = await imap.fetchAll(pageUids, SUMMARY_QUERY, { uid: true });

    return {
      folder: opened.path,
      total: uids.length,
      mails: messages
        .sort((a, b) => b.uid - a.uid)
        .map((message) => summaryOf(mailboxId, opened, message)),
    };
  });
}

// the mail a reference names, in the open connection, and its parts. Fails with MAIL_NOT_FOUND
// when the reference is of another mailbox, or its folder, UIDVALIDITY or mail is gone
async function fetchMail(
  imap: ImapFlow,
  mailboxId: string,
  reference: string,
): Promise<{ mail: TMail; uid: number; parts: TMailParts; rootAttachment: boolean }> {
  const segments = reference.split(":");
  const uid = Number(segments.at(-1));
  const uidValidity = segments.at(-2);
  // NOTE: a folder name may hold a colon; the id and the two numbers never do
  const folder = segments.slice(1, -2).join(":");

  if (segments.length < 4 || segments[0] !== mailboxId || !Number.isInteger(uid)) {
    throw notFound(reference);
  }

  const opened = await openFolder(imap, folder);

  if (opened === undefined || String(opened.uidValidity) !== uidValidity) {
    throw notFound(reference);
  }

  const message = await imap.fetchOne(
    String(uid),
    { ...SUMMARY_QUERY, bodyStructure: true, headers: ["references"] },
    { uid: true },
  );

  if (message === false) {
    throw notFound(reference);
  }

  const parts: TMailParts = { texts: [], attachments: [] };

  if (message.bodyStructure !== undefined) {
    collectParts(message.bodyStructure, parts, undefined);
  }

  const texts: string[] = [];

  for (const text of parts.texts) {
    texts.push(await readText(imap, uid, text));
  }

  const mail: TMail = {
    ...summaryOf(mailboxId, opened, message),
    cc: addressesOf(message.envelope?.cc),
    replyTo: addressesOf(message.envelope?.replyTo),
    messageId: message.envelope?.messageId,
    references: referencesOf(message.headers),
    text: texts.join("\n\n"),
    attachments: parts.attachments.map(attachmentOf),
  };

  const rootAttachment =
    message.bodyStructure !== undefined && parts.attachments.includes(message.bodyStructure);

  return { mail, uid, parts, rootAttachment };
}

// the mail a reference names, read without marking it read. Fails with MAIL_NOT_FOUND when the
// reference is of another mailbox, or its folder, UIDVALIDITY or mail is gone
export function readMail(login: TMailboxLogin, mailboxId: string, reference: string) {
  return withImap(login, async (imap) => (await fetchMail(imap, mailboxId, reference)).mail);
}

// the mail a reference names with the bytes of its images, read without marking it read
export function readTaskMail(
  login: TMailboxLogin,
  mailboxId: string,
  reference: string,
): Promise<TTaskMail> {
  return withImap(login, async (imap) => {
    const { mail, uid, parts, rootAttachment } = await fetchMail(imap, mailboxId, reference);
    const images: TImageBytes[] = [];

    for (const node of parts.attachments) {
      if (SUPPORTED_IMAGE_TYPES.includes(node.type)) {
        images.push({ mimeType: node.type, data: await downloadPart(imap, uid, node) });
      }
    }

    return { ...mail, images, rootAttachment };
  });
}

// marks the mail read, in its folder opened for writing; nothing when the folder's UIDVALIDITY
// changed, so the UID names another mail
export function markRead(login: TMailboxLogin, folder: string, uidValidity: number, uid: number) {
  return withImap(login, async (imap) => {
    const opened = await imap.mailboxOpen(folder);

    if (Number(opened.uidValidity) !== uidValidity) {
      return;
    }

    await imap.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
  });
}
