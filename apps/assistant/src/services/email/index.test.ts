import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  EEventType,
  EMailboxStatus,
  emailContactsTable,
  eventsTable,
  mailboxesTable,
} from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { asc, eq } from "drizzle-orm";
import { ImapFlow, type MessageStructureObject } from "imapflow";
import nodemailer from "nodemailer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import { AgentHarness } from "../ai/agent-harness";
import type { TAgentRunArgs } from "../ai/agent-harness/types";
import { EAgentName } from "../ai/agents";
import type { TTool } from "../ai/tools/define-tool";
import { listEmail } from "../ai/tools/list-email";
import { readEmail } from "../ai/tools/read-email";
import { replyEmail } from "../ai/tools/reply-email";
import { sendEmail } from "../ai/tools/send-email";
import { setUpEmail } from "../ai/tools/set-up-email";
import { updateEmailContact } from "../ai/tools/update-email-contact";
import { Commands } from "../commands";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { CommandTimeoutError, EventBus, type TEventRequester } from "../events";
import { testEventRequester, testMessageOrigin } from "../events/test-utils";
import { EIdentityLinkOwner } from "../identity/schema";
import { EMessagePlatform } from "../messaging/types";
import { SettingsService } from "../settings";
import { DefaultConfigRecord, EConfigKey } from "../settings/schema";
import { AI_FOOTER, EmailService } from ".";

const chatId = "signal:+100";
const trace = { turnId: "test:email", chatId, platform: EMessagePlatform.Signal };
const database = () => DatabaseConnector.instance.database;
const settings = {
  address: "bella@example.com",
  ownerAddresses: ["jan@home.example"],
  imapHost: "mail.example.com",
  imapPort: 993,
  smtpHost: "mail.example.com",
  smtpPort: 465,
  user: "bella@example.com",
};
let directory: string;
let credentialsPath: string;
let previousCredentialsPath: TOption<string>;

// the IMAP and SMTP servers: an error fails that login; the inbox reports UIDVALIDITY 7 and
// UIDNEXT 42. Returns the options each client was created with
function fakeMailServers(imapError: TOption<Error>, smtpError: TOption<Error>) {
  const imapOptions: ImapFlow["options"][] = [];
  const smtpOptions: unknown[] = [];

  spyOn(ImapFlow.prototype, "connect").mockImplementation(async function (this: ImapFlow) {
    imapOptions.push(this.options);

    if (imapError !== undefined) {
      throw imapError;
    }
  });
  spyOn(ImapFlow.prototype, "status").mockResolvedValue({
    path: "INBOX",
    uidNext: 42,
    uidValidity: 7n,
  });
  spyOn(ImapFlow.prototype, "logout").mockResolvedValue(undefined);
  spyOn(ImapFlow.prototype, "close").mockReturnValue(undefined);
  spyOn(nodemailer, "createTransport").mockImplementation((options: unknown) => {
    smtpOptions.push(options);
    return {
      verify: async () => {
        if (smtpError !== undefined) {
          throw smtpError;
        }

        return true;
      },
      close: () => undefined,
    } as never;
  });

  return { imapOptions, smtpOptions };
}

// a tool as the model calls it, for the owner; an error the model sees comes back as
// { error, errorCode }
async function call(
  tool: TTool,
  args: Record<string, unknown>,
  events: TEventRequester = testEventRequester,
) {
  const result = await tool
    .createAgentTool({
      conversationKey: chatId,
      ownerKey: chatId,
      settings: DefaultConfigRecord,
      trace,
      events,
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", args);
  await EventBus.instance.idle();

  if (result.isError === true) {
    const [content] = result.content;
    return { error: content?.type === "text" && content.text, ...(result.details as object) };
  }

  return result.details;
}

// set-up-email as the model calls it, for the owner
function setUp(args: Record<string, unknown>) {
  return call(setUpEmail, args);
}

// a chat message through the commands consumer; returns its reply's text
async function send(content: string) {
  await EventBus.instance.publish({
    type: EEventType.MessageAuthorized,
    source: "test",
    key: chatId,
    trace,
    payload: {
      ...testMessageOrigin(chatId, EMessagePlatform.Signal),
      content,
      attachments: [],
      receivedAt: Date.now(),
    },
    causationId: undefined,
    dedupeKey: undefined,
  });
  await EventBus.instance.idle();
  const replies = await rowsOf(EEventType.ReplyReady);
  return (replies.at(-1)?.payload as { text: string }).text;
}

async function rowsOf(type: EEventType) {
  return database()
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, type))
    .orderBy(asc(eventsTable.seq));
}

async function noticeTexts() {
  return (await rowsOf(EEventType.NoticeReady)).map(
    (row) => (row.payload as { text: string }).text,
  );
}

async function mailboxes() {
  return database().select().from(mailboxesTable).orderBy(asc(mailboxesTable.createdAt));
}

async function storedPasswords() {
  const file = Bun.file(credentialsPath);

  if (!(await file.exists())) {
    return {};
  }

  return file.json();
}

// the Email specialist's system prompt for the owner
function specialistPrompt(ownerKey: string) {
  const harness = AgentHarness.instance as unknown as {
    createSystemPrompt(args: TAgentRunArgs): Promise<string>;
  };

  return harness.createSystemPrompt({
    name: EAgentName.Email,
    prompt: "Is my email set up?",
    conversationKey: ownerKey,
    ownerKey,
    settings: DefaultConfigRecord,
    currentTimeContext: undefined,
    platform: undefined,
    trace,
    events: testEventRequester,
    parentToolCallId: undefined,
    signal: undefined,
  });
}

// a mail on the fake IMAP server; parts: the decoded text of each body part by part number
type TFakeMail = {
  uid: number;
  seen: boolean;
  envelope: Record<string, unknown>;
  bodyStructure: MessageStructureObject;
  parts: Record<string, string>;
  references?: string;
};

// a connected mailbox m1 of the owner, its password saved
async function connectMailbox() {
  const now = new Date();
  await database()
    .insert(mailboxesTable)
    .values({
      id: "m1",
      ownerKey: chatId,
      ...settings,
      status: EMailboxStatus.Connected,
      uidValidity: 7,
      lastUid: 41,
      createdAt: now,
      updatedAt: now,
    });
  await Bun.write(credentialsPath, JSON.stringify({ m1: "hunter2" }));
}

// the IMAP server: folders by path, each with its UIDVALIDITY and mail in arrival order; Sent
// is the special-use \Sent folder. Records every folder opened and every append
function fakeImap(folders: Record<string, { uidValidity: bigint; mails: TFakeMail[] }>) {
  const opened: { path: string; readOnly: unknown }[] = [];
  const appended: { path: string; raw: string; flags: unknown }[] = [];
  let current = "";
  const mailsOf = () => folders[current]?.mails ?? [];
  const fetched = (mail: TFakeMail, seq: number) => ({
    seq,
    uid: mail.uid,
    envelope: mail.envelope,
    flags: new Set(mail.seen ? ["\\Seen"] : []),
    bodyStructure: mail.bodyStructure,
    headers: Buffer.from(`References: ${mail.references ?? ""}\r\n`),
  });

  spyOn(ImapFlow.prototype, "connect").mockResolvedValue(undefined);
  spyOn(ImapFlow.prototype, "logout").mockResolvedValue(undefined);
  spyOn(ImapFlow.prototype, "close").mockReturnValue(undefined);
  spyOn(ImapFlow.prototype, "list").mockImplementation(async () =>
    Object.keys(folders).map(
      (path) => ({ path, name: path, specialUse: path === "Sent" ? "\\Sent" : undefined }) as never,
    ),
  );
  spyOn(ImapFlow.prototype, "mailboxOpen").mockImplementation(async (path, options) => {
    current = String(path);
    opened.push({ path: current, readOnly: options?.readOnly });
    const folder = folders[current];
    return {
      path: current,
      uidValidity: folder?.uidValidity,
      exists: folder?.mails.length,
    } as never;
  });
  spyOn(ImapFlow.prototype, "fetchAll").mockImplementation(async (range, _query, options) => {
    const mails = mailsOf();

    if (options?.uid === true) {
      const uids = range as number[];
      return mails.flatMap((mail, index) =>
        uids.includes(mail.uid) ? [fetched(mail, index + 1)] : [],
      );
    }

    const [first, last] = String(range).split(":").map(Number);
    return mails
      .slice((first ?? 1) - 1, last)
      .map((mail, index) => fetched(mail, (first ?? 1) + index));
  });
  spyOn(ImapFlow.prototype, "fetchOne").mockImplementation(async (uid) => {
    const index = mailsOf().findIndex((mail) => mail.uid === Number(uid));
    const mail = mailsOf()[index];

    if (mail === undefined) {
      return false;
    }

    return fetched(mail, index + 1) as never;
  });
  spyOn(ImapFlow.prototype, "download").mockImplementation(async (uid, part) => {
    const mail = mailsOf().find((entry) => entry.uid === Number(uid));
    return {
      meta: {},
      content: Readable.from([Buffer.from(mail?.parts[part ?? ""] ?? "")]),
    } as never;
  });
  spyOn(ImapFlow.prototype, "search").mockImplementation(async (query) => {
    const messageId = (query.header as TOption<Record<string, string>>)?.["message-id"];

    return mailsOf()
      .filter((mail) => {
        if (messageId !== undefined) {
          return mail.envelope.messageId === messageId;
        }

        return JSON.stringify(mail.envelope.from).includes(String(query.from ?? ""));
      })
      .map((mail) => mail.uid);
  });
  spyOn(ImapFlow.prototype, "append").mockImplementation(async (path, raw, flags) => {
    appended.push({ path: String(path), raw: raw.toString(), flags });
    return false;
  });

  return { opened, appended };
}

// what the SMTP server answers a send that it took for every recipient but the refused ones
function sendInfo(refused: string[]) {
  return { rejected: refused } as never;
}

// the SMTP server; failure: an error its send ends with; refused: recipients it does not take.
// Records each send's envelope and bytes
function fakeSmtp(failure: TOption<Error>, refused: string[] = []) {
  const sent: { envelope: { from: string; to: string[] }; raw: string }[] = [];

  spyOn(SMTPConnection.prototype, "connect").mockImplementation((done) => done?.());
  spyOn(SMTPConnection.prototype, "login").mockImplementation((_auth, done) => done(null, true));
  spyOn(SMTPConnection.prototype, "send").mockImplementation((envelope, raw, done) => {
    if (failure !== undefined) {
      done(failure, undefined as never);
      return;
    }

    sent.push({ envelope: envelope as never, raw: raw.toString() });
    done(null, sendInfo(refused));
  });
  spyOn(SMTPConnection.prototype, "quit").mockReturnValue(undefined);
  spyOn(SMTPConnection.prototype, "close").mockReturnValue(undefined);

  return sent;
}

const textPart = (part: string) => ({ part, type: "text/plain", parameters: { charset: "utf-8" } });

// Jan's mail to Bella and Anna, copied to Piotr: a text body and a photo
const janMail: TFakeMail = {
  uid: 41,
  seen: false,
  envelope: {
    date: new Date("2026-12-15T09:30:00Z"),
    subject: "Friday",
    messageId: "<jan-1@home.example>",
    from: [{ name: "Jan", address: "jan@home.example" }],
    to: [{ address: "bella@example.com" }, { name: "Anna", address: "anna@example.com" }],
    cc: [{ address: "piotr@example.com" }],
  },
  bodyStructure: {
    type: "multipart/mixed",
    childNodes: [
      textPart("1"),
      {
        part: "2",
        type: "image/jpeg",
        encoding: "base64",
        size: 4000,
        disposition: "inline",
        dispositionParameters: { filename: "photo.jpg" },
      },
    ],
  },
  parts: { "1": "Does Friday work?" },
  references: "<thread-0@home.example>",
};

// a newsletter with an HTML body only, already read
const newsletter: TFakeMail = {
  uid: 42,
  seen: true,
  envelope: { subject: "News", from: [{ address: "news@shop.example" }] },
  bodyStructure: { type: "text/html", parameters: { charset: "utf-8" } },
  parts: {
    "1": "<html><body><h1>Sale</h1><p>Everything <b>half</b> price</p><script>x()</script></body></html>",
  },
};

const htmlPart = (part: string) => ({ part, type: "text/html", parameters: { charset: "utf-8" } });

// a shop's receipt whose sender left the plain version of the HTML blank
const receipt: TFakeMail = {
  uid: 43,
  seen: false,
  envelope: { subject: "Your order", from: [{ address: "orders@shop.example" }] },
  bodyStructure: { type: "multipart/alternative", childNodes: [textPart("1"), htmlPart("2")] },
  parts: { "1": "\r\n", "2": "<html><body><p>Your order <b>was sent</b></p></body></html>" },
};

// an HTML-only post to a mailing list: the list server wrapped it and added its plain footer
const listPost: TFakeMail = {
  uid: 44,
  seen: false,
  envelope: { subject: "[Garden] Meeting", from: [{ address: "anna@example.com" }] },
  bodyStructure: {
    type: "multipart/mixed",
    childNodes: [htmlPart("1"), { ...textPart("2"), disposition: "inline" }],
  },
  parts: {
    "1": "<html><body><p>The meeting moved to <b>Monday</b></p></body></html>",
    "2": "_______________________________________________\nGarden mailing list\ngarden@lists.example\n",
  },
};

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-email-"));
  credentialsPath = join(directory, "email-credentials.json");
  previousCredentialsPath = Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH;
  Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH = credentialsPath;
  await resetEventTables();
  await database().delete(mailboxesTable);
  await database().delete(emailContactsTable);
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(Commands, { _instance: undefined });
  Object.assign(EmailService, { _instance: undefined });
  Commands.instance.setup();
  EmailService.instance.setup();
  Object.assign(EmailService.instance, { sentCopyDelayMs: 0 });
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  mock.restore();
  await database().delete(mailboxesTable);
  await database().delete(emailContactsTable);
  if (previousCredentialsPath === undefined) {
    delete Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH;
  } else {
    Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH = previousCredentialsPath;
  }
  await rm(directory, { recursive: true, force: true });
});

describe("email", () => {
  test("a set-up mailbox waits for its password, and the Email specialist sees it", async () => {
    expect(await specialistPrompt(chatId)).toContain(
      "<mailbox>\nNo mailbox is set up.\n</mailbox>",
    );

    expect(await setUp(settings)).toEqual({
      ...settings,
      status: EMailboxStatus.AwaitingPassword,
    });
    expect(await specialistPrompt(chatId)).toContain(
      `<mailbox>\n${JSON.stringify({ ...settings, status: EMailboxStatus.AwaitingPassword })}\n</mailbox>`,
    );
    expect(await noticeTexts()).toEqual([
      "My mailbox bella@example.com is now set to IMAP mail.example.com:993 and SMTP mail.example.com:465, login bella@example.com. Send !email-auth PASSWORD to connect it. If you do not recognise these servers, send nothing.",
    ]);
    expect(await specialistPrompt("signal:+200")).toContain("No mailbox is set up.");
  });

  test("a good password logs in over TLS, is saved, and starts the inbox cursor", async () => {
    const servers = fakeMailServers(undefined, undefined);
    await setUp(settings);

    expect(await send("!email-auth correct horse")).toBe(
      "Logged in to bella@example.com over IMAP and SMTP and saved the password.",
    );

    const [mailbox] = await mailboxes();
    expect(mailbox).toMatchObject({
      status: EMailboxStatus.Connected,
      uidValidity: 7,
      lastUid: 41,
    });
    expect(await storedPasswords()).toEqual({ [mailbox?.id ?? ""]: "correct horse" });
    expect(servers.imapOptions).toEqual([
      expect.objectContaining({
        host: "mail.example.com",
        port: 993,
        secure: true,
        auth: { user: "bella@example.com", pass: "correct horse" },
      }),
    ]);
    expect(servers.smtpOptions).toEqual([
      expect.objectContaining({ port: 465, secure: true, requireTLS: true }),
    ]);
    // the password is in no stored event and no stored reply
    const [reply] = await rowsOf(EEventType.ReplyReady);
    expect(reply?.payload).toMatchObject({
      confidential: true,
      display: { text: "password saved", request: { text: "!email-auth" } },
    });
    for (const type of [EEventType.MessageAuthorized, EEventType.EmailAuthSaveRequested]) {
      expect((await rowsOf(type)).map((row) => row.payload)).toEqual([null]);
    }
    expect(await specialistPrompt(chatId)).toContain('"status":"connected"');
  });

  test("a login to a mailbox with no owner address asks for the owner's addresses", async () => {
    fakeMailServers(undefined, undefined);
    await setUp({ ...settings, ownerAddresses: [] });

    expect(await send("!email-auth correct horse")).toBe(
      "Logged in to bella@example.com over IMAP and SMTP and saved the password. Tell me which addresses you will write from, so I can take your mail as tasks.",
    );
  });

  test("a wrong password or a missing mailbox saves nothing and says why", async () => {
    fakeMailServers(
      Object.assign(new Error("Command failed"), {
        authenticationFailed: true,
        responseText: "[AUTHENTICATIONFAILED] Invalid credentials",
      }),
      undefined,
    );

    expect(await send("!email-auth hunter2")).toBe(
      "The password was not saved: No mailbox is set up yet",
    );

    await setUp(settings);
    expect(await send("!email-auth hunter2")).toBe(
      "The password was not saved: IMAP server mail.example.com:993 refused the login: the password or login name is probably wrong. The server said: [AUTHENTICATIONFAILED] Invalid credentials",
    );
    expect(await storedPasswords()).toEqual({});
    expect(await mailboxes()).toEqual([
      expect.objectContaining({
        status: EMailboxStatus.AwaitingPassword,
        uidValidity: null,
        lastUid: null,
      }),
    ]);
  });

  test("an SMTP login that fails saves nothing either", async () => {
    fakeMailServers(
      undefined,
      Object.assign(new Error("Invalid login: 535 Authentication failed"), {
        code: "EAUTH",
        response: "535 Authentication failed",
      }),
    );
    await setUp(settings);

    expect(await send("!email-auth hunter2")).toBe(
      "The password was not saved: SMTP server mail.example.com:465 refused the login: the password or login name is probably wrong. The server said: 535 Authentication failed",
    );
    expect(await storedPasswords()).toEqual({});
  });

  test("a new server is a new mailbox without the password; new addresses keep it", async () => {
    const servers = fakeMailServers(undefined, undefined);
    await setUp(settings);
    await send("!email-auth hunter2");
    const [first] = await mailboxes();

    await setUp({
      ...settings,
      address: "bella@example.org",
      ownerAddresses: ["jan@home.example", "jan@work.example"],
    });
    expect(await mailboxes()).toEqual([
      expect.objectContaining({
        id: first?.id,
        address: "bella@example.org",
        ownerAddresses: ["jan@home.example", "jan@work.example"],
        status: EMailboxStatus.Connected,
      }),
    ]);
    expect(Object.keys(await storedPasswords())).toEqual([first?.id ?? ""]);
    expect((await noticeTexts()).at(-1)).toBe(
      "My mailbox address is now bella@example.org. I take mail from jan@home.example, jan@work.example as your tasks. If you did not ask for this, tell me in chat.",
    );
    expect(await noticeTexts()).toHaveLength(2);

    // a request that changes nothing sends nothing; an emptied owner list is named
    await setUp({
      ...settings,
      address: "bella@example.org",
      ownerAddresses: ["jan@home.example", "jan@work.example"],
    });
    expect(await noticeTexts()).toHaveLength(2);
    await setUp({ ...settings, address: "bella@example.org", ownerAddresses: [] });
    expect((await noticeTexts()).at(-1)).toBe(
      "My mailbox address is now bella@example.org. I take no mail as your tasks. If you did not ask for this, tell me in chat.",
    );
    expect(await noticeTexts()).toHaveLength(3);

    expect(
      await setUp({ ...settings, imapHost: "imap.example.net", imapPort: 143, smtpPort: 587 }),
    ).toMatchObject({
      status: EMailboxStatus.AwaitingPassword,
    });
    const [second] = await mailboxes();
    expect(second?.id).not.toBe(first?.id);
    expect(second).toMatchObject({ uidValidity: null, lastUid: null });
    expect(await storedPasswords()).toEqual({});
    expect((await noticeTexts()).at(-1)).toBe(
      "My mailbox bella@example.com is now set to IMAP imap.example.net:143 and SMTP mail.example.com:587, login bella@example.com. Send !email-auth PASSWORD to connect it. If you do not recognise these servers, send nothing.",
    );
    expect(await noticeTexts()).toHaveLength(4);

    // the new ports log in over STARTTLS, which must succeed
    await send("!email-auth hunter2");
    expect(servers.imapOptions.at(-1)).toMatchObject({
      port: 143,
      secure: false,
      doSTARTTLS: true,
    });
    expect(servers.smtpOptions.at(-1)).toMatchObject({
      port: 587,
      secure: false,
      requireTLS: true,
    });
  });

  describe("an address linked to an account", () => {
    const ownerKey = "account:cezary";

    async function store(id: string, owner: string) {
      const now = new Date();
      await database()
        .insert(mailboxesTable)
        .values({
          id,
          ownerKey: owner,
          ...settings,
          status: EMailboxStatus.Connected,
          uidValidity: 7,
          lastUid: 41,
          createdAt: now,
          updatedAt: now,
        });
    }

    async function link() {
      await EventBus.instance.publish({
        type: EEventType.IdentityLinkQuiet,
        source: "test",
        key: chatId,
        trace,
        payload: {
          accountId: "cezary",
          channel: EMessagePlatform.Signal,
          address: "+100",
          chatKey: chatId,
          conversationKey: "bella:cezary",
          ownerKey,
        },
        causationId: undefined,
        dedupeKey: undefined,
      });
      await EventBus.instance.idle();
    }

    test("moves the address's mailbox to the account with its password", async () => {
      await store("m1", chatId);
      await Bun.write(credentialsPath, JSON.stringify({ m1: "hunter2" }));

      await link();

      expect(await mailboxes()).toEqual([expect.objectContaining({ id: "m1", ownerKey })]);
      expect(await storedPasswords()).toEqual({ m1: "hunter2" });
      expect((await rowsOf(EEventType.IdentityLinkMoved)).map((row) => row.payload)).toEqual([
        expect.objectContaining({ owner: EIdentityLinkOwner.Email }),
      ]);
    });

    test("moves the address's email contacts, merged by address", async () => {
      const now = new Date();
      const contact = (id: string, ownerKey: string, name: string, address: string) => ({
        id,
        ownerKey,
        name,
        address,
        createdAt: now,
        updatedAt: now,
      });
      await database()
        .insert(emailContactsTable)
        .values([
          contact("c1", chatId, "Anna from Signal", "anna@example.com"),
          contact("c2", chatId, "Jan", "jan@home.example"),
          contact("c3", ownerKey, "Anna", "anna@example.com"),
        ]);

      await link();

      expect(await EmailService.instance.contacts(ownerKey)).toEqual([
        { name: "Anna", address: "anna@example.com" },
        { name: "Jan", address: "jan@home.example" },
      ]);
      expect(await EmailService.instance.contacts(chatId)).toEqual([]);
    });

    test("keeps the account's own mailbox and drops the address's with its password", async () => {
      await store("m1", chatId);
      await store("m2", ownerKey);
      await Bun.write(credentialsPath, JSON.stringify({ m1: "hunter2", m2: "swordfish" }));

      await link();

      expect(await mailboxes()).toEqual([expect.objectContaining({ id: "m2", ownerKey })]);
      expect(await storedPasswords()).toEqual({ m2: "swordfish" });
    });
  });
});

describe("mail in chat", () => {
  test("lists and reads mail, text and attachments, and leaves it unread", async () => {
    await connectMailbox();
    const imap = fakeImap({ INBOX: { uidValidity: 9n, mails: [janMail, newsletter] } });

    expect(await call(listEmail, {})).toEqual({
      folder: "INBOX",
      total: 2,
      page: 1,
      mails: [
        {
          reference: "m1:INBOX:9:42",
          from: "news@shop.example",
          to: "",
          date: undefined,
          subject: "News",
          unread: false,
        },
        {
          reference: "m1:INBOX:9:41",
          from: "Jan <jan@home.example>",
          to: "bella@example.com, Anna <anna@example.com>",
          date: "2026-12-15T09:30:00.000Z",
          subject: "Friday",
          unread: true,
        },
      ],
    });
    expect(await call(readEmail, { reference: "m1:INBOX:9:41" })).toEqual({
      reference: "m1:INBOX:9:41",
      from: "Jan <jan@home.example>",
      to: "bella@example.com, Anna <anna@example.com>",
      cc: "piotr@example.com",
      date: "2026-12-15T09:30:00.000Z",
      subject: "Friday",
      unread: true,
      text: "Does Friday work?",
      attachments: [{ name: "photo.jpg", type: "image/jpeg", size: 3000 }],
    });
    // an HTML-only mail reads as Markdown, without its scripts
    expect(await call(readEmail, { reference: "m1:INBOX:9:42" })).toMatchObject({
      text: "Sale\n====\n\nEverything **half** price",
      attachments: [],
    });
    expect(imap.opened.map(({ readOnly }) => readOnly)).toEqual([true, true, true]);
  });

  test("an HTML mail with a blank plain version, or under a list's plain footer, reads its HTML", async () => {
    await connectMailbox();
    fakeImap({ INBOX: { uidValidity: 9n, mails: [receipt, listPost] } });

    expect(await call(readEmail, { reference: "m1:INBOX:9:43" })).toMatchObject({
      text: "Your order **was sent**",
      attachments: [],
    });
    expect(await call(readEmail, { reference: "m1:INBOX:9:44" })).toMatchObject({
      text: "The meeting moved to **Monday**\n\n_______________________________________________\nGarden mailing list\ngarden@lists.example\n",
      attachments: [],
    });
  });

  test("a reference that no longer resolves answers not found", async () => {
    await connectMailbox();
    fakeImap({ INBOX: { uidValidity: 10n, mails: [janMail] } });

    for (const reference of ["m1:INBOX:9:41", "m1:INBOX:10:99", "m0:INBOX:10:41", "m1:Old:10:41"]) {
      expect(await call(readEmail, { reference })).toMatchObject({
        errorCode: "mail-not-found",
        error: expect.stringContaining("Search again"),
      });
    }
  });

  test("sends from Bella's address with the AI footer and saves the Sent copy", async () => {
    await connectMailbox();
    const imap = fakeImap({
      INBOX: { uidValidity: 9n, mails: [] },
      Sent: { uidValidity: 3n, mails: [] },
    });
    const smtp = fakeSmtp(undefined);

    const result = await call(sendEmail, {
      to: ["anna@example.com"],
      cc: ["piotr@example.com"],
      subject: "Meeting",
      text: "It moves to 3 pm.",
    });

    expect(result).toMatchObject({ sent: true, to: "anna@example.com", cc: "piotr@example.com" });
    expect(smtp).toHaveLength(1);
    const [mail] = smtp;
    expect(mail?.envelope).toEqual({
      from: "bella@example.com",
      to: ["anna@example.com", "piotr@example.com"],
    });
    expect(mail?.raw).toContain("From: Bellatrix <bella@example.com>");
    expect(mail?.raw).toContain("Subject: Meeting");
    expect(mail?.raw).toContain(`It moves to 3 pm.\r\n\r\n-- \r\n${AI_FOOTER}`);
    expect((await rowsOf(EEventType.EmailSent)).map((row) => row.payload)).toEqual([
      {
        ownerKey: chatId,
        messageId: (result as { messageId: string }).messageId,
        recipients: ["anna@example.com", "piotr@example.com"],
        refused: [],
      },
    ]);
    // the text leaves the log once the send is answered
    expect((await rowsOf(EEventType.EmailSendRequested)).map((row) => row.payload)).toEqual([null]);
    expect(imap.appended).toEqual([{ path: "Sent", raw: mail?.raw ?? "", flags: ["\\Seen"] }]);
  });

  test("leaves the footer out when it is off, and the Sent copy when the provider saved one", async () => {
    await connectMailbox();
    spyOn(SettingsService.instance, "getAll").mockResolvedValue({
      ...DefaultConfigRecord,
      [EConfigKey.EmailAiFooter]: "false",
    });
    const folders = { Sent: { uidValidity: 3n, mails: [] as TFakeMail[] } };
    const imap = fakeImap(folders);
    const smtp = fakeSmtp(undefined);
    // the provider files what its SMTP server sends
    spyOn(SMTPConnection.prototype, "send").mockImplementation((envelope, raw, done) => {
      const messageId = /^Message-ID: (.*)$/m.exec(raw.toString())?.[1]?.trim();
      folders.Sent.mails.push({ ...newsletter, uid: 1, envelope: { messageId } });
      smtp.push({ envelope: envelope as never, raw: raw.toString() });
      done(null, sendInfo([]));
    });

    await call(sendEmail, { to: ["anna@example.com"], subject: "Hi", text: "Hello." });

    expect(smtp[0]?.raw).not.toContain(AI_FOOTER);
    expect(imap.appended).toEqual([]);
  });

  test("a reply threads under the mail and goes to its sender, or to everyone", async () => {
    await connectMailbox();
    fakeImap({
      INBOX: { uidValidity: 9n, mails: [janMail] },
      Sent: { uidValidity: 3n, mails: [] },
    });
    const smtp = fakeSmtp(undefined);

    await call(replyEmail, { reference: "m1:INBOX:9:41", text: "Friday works." });
    await call(replyEmail, { reference: "m1:INBOX:9:41", text: "Friday works.", replyAll: true });

    const [reply, replyAll] = smtp;
    expect(reply?.envelope.to).toEqual(["jan@home.example"]);
    expect(reply?.raw).toContain("To: Jan <jan@home.example>");
    expect(reply?.raw).toContain("Subject: Re: Friday");
    expect(reply?.raw).toContain("In-Reply-To: <jan-1@home.example>");
    expect(reply?.raw).toContain("References: <thread-0@home.example> <jan-1@home.example>");
    expect(replyAll?.envelope.to).toEqual([
      "jan@home.example",
      "anna@example.com",
      "piotr@example.com",
    ]);
    expect(replyAll?.raw).toContain("Cc: Anna <anna@example.com>, piotr@example.com");
  });

  test("a recipient the server refused is named; the mail went to the others", async () => {
    await connectMailbox();
    fakeImap({ Sent: { uidValidity: 3n, mails: [] } });
    const smtp = fakeSmtp(undefined, ["piotr@example.com"]);

    expect(
      await call(sendEmail, {
        to: ["anna@example.com"],
        cc: ["piotr@example.com"],
        subject: "Hi",
        text: "Hello.",
      }),
    ).toMatchObject({ sent: true, refused: "piotr@example.com" });
    expect(smtp).toHaveLength(1);
    expect((await rowsOf(EEventType.EmailSent)).map((row) => row.payload)).toEqual([
      expect.objectContaining({
        recipients: ["anna@example.com", "piotr@example.com"],
        refused: ["piotr@example.com"],
      }),
    ]);
  });

  test("a refused send fails; a broken or unanswered one may have gone out", async () => {
    await connectMailbox();
    const imap = fakeImap({ Sent: { uidValidity: 3n, mails: [] } });
    const refused = Object.assign(new Error("Message failed: 550 mailbox unavailable"), {
      responseCode: 550,
      command: "DATA",
    });
    fakeSmtp(refused);
    const args = { to: ["anna@example.com"], subject: "Hi", text: "Hello." };

    expect(await call(sendEmail, args)).toMatchObject({
      errorCode: "failed",
      error: expect.stringContaining("550 mailbox unavailable"),
    });

    mock.restore();
    fakeImap({ Sent: { uidValidity: 3n, mails: [] } });
    fakeSmtp(Object.assign(new Error("Connection closed unexpectedly"), { command: "CONN" }));
    expect(await call(sendEmail, args)).toMatchObject({ errorCode: "send-uncertain" });

    const timedOut: TEventRequester = {
      request: async () => {
        throw new CommandTimeoutError("timed out");
      },
      waitFor: testEventRequester.waitFor,
    };
    expect(await call(sendEmail, args, timedOut)).toMatchObject({ errorCode: "send-uncertain" });
    expect(imap.appended).toEqual([]);
  });

  test("saves, renames and deletes email contacts, which the specialist sees", async () => {
    expect(await specialistPrompt(chatId)).toContain(
      "<email_contacts>\nNo email contacts are saved.\n</email_contacts>",
    );

    await call(updateEmailContact, { action: "save", name: "Anna", address: "anna@example.com" });
    expect(
      await call(updateEmailContact, {
        action: "save",
        name: "Anna Nowak",
        address: "Anna@Example.com",
      }),
    ).toEqual({ contacts: [{ name: "Anna Nowak", address: "anna@example.com" }] });
    expect(await specialistPrompt(chatId)).toContain(
      '<email_contacts>\n[{"name":"Anna Nowak","address":"anna@example.com"}]\n</email_contacts>',
    );

    expect(
      await call(updateEmailContact, { action: "delete", address: "jan@home.example" }),
    ).toMatchObject({ errorCode: "email-contact-not-found" });
    expect(
      await call(updateEmailContact, { action: "delete", address: "anna@example.com" }),
    ).toEqual({ contacts: [] });
  });

  test("a mail tool before the mailbox is connected asks to finish setup", async () => {
    const notConnected = {
      errorCode: "mailbox-not-connected",
      error: expect.stringContaining("!email-auth"),
    };

    expect(await call(listEmail, {})).toMatchObject(notConnected);

    await setUp(settings);
    expect(await call(readEmail, { reference: "m1:INBOX:9:41" })).toMatchObject(notConnected);
    expect(
      await call(sendEmail, { to: ["anna@example.com"], subject: "Hi", text: "Hello." }),
    ).toMatchObject(notConnected);
  });
});
