import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { contactLinkCodesTable, contactsTable, EEventType, eventsTable } from "@bellaclaw/database";
import { asc, eq } from "drizzle-orm";
import { ContactsService } from "../contacts";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { testMessageOrigin } from "../events/test-utils";
import { EMessagePlatform } from "../messaging/types";
import { Commands } from ".";

const WIKTORIA = "signal:+100";
const CEZARY = "signal:+200";
const database = () => DatabaseConnector.instance.database;

async function lastReply() {
  const replies = await database()
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, EEventType.ReplyReady))
    .orderBy(asc(eventsTable.seq));
  return replies.at(-1)?.payload as { text: string; confidential?: boolean };
}

// sends a message from the chat through the commands consumer and returns its reply
async function send(chatId: string, content: string) {
  await EventBus.instance.publish({
    type: EEventType.MessageAuthorized,
    source: "test",
    key: chatId,
    trace: { turnId: "test:link", chatId, platform: EMessagePlatform.Signal },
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
  return lastReply();
}

// the code a !link me reply carries
async function generate(chatId: string, name: string) {
  const reply = await send(chatId, `!link me ${name}`);
  const code = reply.text.match(/Your code: ([A-Z2-9]{8})/)?.[1];

  if (code === undefined) {
    throw new Error(`No code in ${reply.text}`);
  }

  return code;
}

async function contactsOf(ownerKey: string) {
  return database()
    .select({
      name: contactsTable.name,
      targetOwnerKey: contactsTable.targetOwnerKey,
      knownAs: contactsTable.knownAs,
    })
    .from(contactsTable)
    .where(eq(contactsTable.ownerKey, ownerKey));
}

async function clear() {
  await database().delete(contactsTable);
  await database().delete(contactLinkCodesTable);
}

beforeEach(async () => {
  await resetEventTables();
  await clear();
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(Commands, { _instance: undefined });
  Object.assign(ContactsService, { _instance: undefined });
  Commands.instance.setup();
  ContactsService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  await clear();
});

describe("!link", () => {
  test("the redeemer gets a contact for the generator; the generator gets none", async () => {
    const reply = await send(WIKTORIA, "!link me Cezary");
    expect(reply.confidential).toBe(true);
    const code = reply.text.match(/Your code: ([A-Z2-9]{8})/)?.[1] ?? "";
    expect(reply.text).toContain(`!link ${code}`);

    // matched without regard to case
    const redeemed = await send(CEZARY, `!link ${code.toLowerCase()} Wiktoria`);

    expect(redeemed.text).toBe("Wiktoria is now in your contacts.");
    expect(await contactsOf(CEZARY)).toEqual([
      { name: "Wiktoria", targetOwnerKey: WIKTORIA, knownAs: "Cezary" },
    ]);
    expect(await contactsOf(WIKTORIA)).toEqual([]);
  });

  test("a code works once", async () => {
    const code = await generate(WIKTORIA, "Cezary");
    await send(CEZARY, `!link ${code} Wiktoria`);

    const again = await send("signal:+300", `!link ${code} Wiktoria`);

    expect(again.text).toContain("unknown, expired or already used");
    expect(await contactsOf("signal:+300")).toEqual([]);
  });

  test("rejects an unknown or expired code", async () => {
    expect((await send(CEZARY, "!link ABCDEFGH Wiktoria")).text).toContain(
      "unknown, expired or already used",
    );

    const code = await generate(WIKTORIA, "Cezary");
    await database()
      .update(contactLinkCodesTable)
      .set({ expiresAt: new Date(Date.now() - 1) })
      .where(eq(contactLinkCodesTable.code, code));

    expect((await send(CEZARY, `!link ${code} Wiktoria`)).text).toContain(
      "unknown, expired or already used",
    );
    expect(await contactsOf(CEZARY)).toEqual([]);
  });

  test("rejects a missing name", async () => {
    expect((await send(WIKTORIA, "!link me")).text).toStartWith("Usage:");

    const code = await generate(WIKTORIA, "Cezary");

    expect((await send(CEZARY, `!link ${code}`)).text).toStartWith("Usage:");
    expect(await contactsOf(CEZARY)).toEqual([]);
  });

  test("rejects the redeemer's own code", async () => {
    const code = await generate(WIKTORIA, "Cezary");

    expect((await send(WIKTORIA, `!link ${code} Me`)).text).toContain("your own code");
    expect(await contactsOf(WIKTORIA)).toEqual([]);
  });

  test("rejects a name the redeemer uses for another contact, and keeps the code", async () => {
    await send(CEZARY, `!link ${await generate(WIKTORIA, "Cezary")} Wiktoria`);
    const code = await generate("signal:+300", "Cezary");

    expect((await send(CEZARY, `!link ${code} wiktoria`)).text).toContain(
      "another contact called wiktoria",
    );
    expect((await send(CEZARY, `!link ${code} Ola`)).text).toBe("Ola is now in your contacts.");
  });

  test("a second code from the same person renames the contact instead of adding one", async () => {
    await send(CEZARY, `!link ${await generate(WIKTORIA, "Cezary")} Wiktoria`);

    await send(CEZARY, `!link ${await generate(WIKTORIA, "Czarek")} Wika`);

    expect(await contactsOf(CEZARY)).toEqual([
      { name: "Wika", targetOwnerKey: WIKTORIA, knownAs: "Czarek" },
    ]);
  });
});
