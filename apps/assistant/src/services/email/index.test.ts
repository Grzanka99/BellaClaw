import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EEventType, EMailboxStatus, eventsTable, mailboxesTable } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { asc, eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { AgentHarness } from "../ai/agent-harness";
import type { TAgentRunArgs } from "../ai/agent-harness/types";
import { EAgentName } from "../ai/agents";
import { setUpEmail } from "../ai/tools/set-up-email";
import { Commands } from "../commands";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { testEventRequester, testMessageOrigin } from "../events/test-utils";
import { EIdentityLinkOwner } from "../identity/schema";
import { EMessagePlatform } from "../messaging/types";
import { DefaultConfigRecord } from "../settings/schema";
import { EmailService } from ".";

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

// set-up-email as the model calls it, for the owner
async function setUp(args: Record<string, unknown>) {
  const result = await setUpEmail
    .createAgentTool({
      conversationKey: chatId,
      ownerKey: chatId,
      settings: DefaultConfigRecord,
      trace,
      events: testEventRequester,
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", args);
  await EventBus.instance.idle();
  return result.details;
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

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-email-"));
  credentialsPath = join(directory, "email-credentials.json");
  previousCredentialsPath = Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH;
  Bun.env.BELLACLAW_EMAIL_CREDENTIALS_PATH = credentialsPath;
  await resetEventTables();
  await database().delete(mailboxesTable);
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(Commands, { _instance: undefined });
  Object.assign(EmailService, { _instance: undefined });
  Commands.instance.setup();
  EmailService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  mock.restore();
  await database().delete(mailboxesTable);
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

  test("a wrong password or a missing mailbox saves nothing and says why", async () => {
    fakeMailServers(new Error("Authentication failed"), undefined);

    expect(await send("!email-auth hunter2")).toBe(
      "The password was not saved: No mailbox is set up yet",
    );

    await setUp(settings);
    expect(await send("!email-auth hunter2")).toBe(
      "The password was not saved: IMAP login to mail.example.com:993 failed: Authentication failed",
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
    fakeMailServers(undefined, new Error("Invalid login: 535 Authentication failed"));
    await setUp(settings);

    expect(await send("!email-auth hunter2")).toBe(
      "The password was not saved: SMTP login to mail.example.com:465 failed: Invalid login: 535 Authentication failed",
    );
    expect(await storedPasswords()).toEqual({});
  });

  test("a new server is a new mailbox without the password; new addresses keep it", async () => {
    const servers = fakeMailServers(undefined, undefined);
    await setUp(settings);
    await send("!email-auth hunter2");
    const [first] = await mailboxes();

    await setUp({ ...settings, ownerAddresses: ["jan@home.example", "jan@work.example"] });
    expect(await mailboxes()).toEqual([
      expect.objectContaining({
        id: first?.id,
        ownerAddresses: ["jan@home.example", "jan@work.example"],
        status: EMailboxStatus.Connected,
      }),
    ]);
    expect(Object.keys(await storedPasswords())).toEqual([first?.id ?? ""]);

    expect(await setUp({ ...settings, imapPort: 143, smtpPort: 587 })).toMatchObject({
      status: EMailboxStatus.AwaitingPassword,
    });
    const [second] = await mailboxes();
    expect(second?.id).not.toBe(first?.id);
    expect(second).toMatchObject({ uidValidity: null, lastUid: null });
    expect(await storedPasswords()).toEqual({});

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
