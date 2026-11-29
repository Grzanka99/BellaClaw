import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { contactLinkCodesTable, contactsTable, EEventType, eventsTable } from "@bellaclaw/database";
import { asc, eq } from "drizzle-orm";
import { updateContact } from "../ai/tools/update-contact";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { testEventRequester } from "../events/test-utils";
import { EIdentityLinkOwner } from "../identity/schema";
import { EMessagePlatform } from "../messaging/types";
import { DefaultConfigRecord } from "../settings/schema";
import { ContactsService } from ".";

const database = () => DatabaseConnector.instance.database;

async function store(id: string, ownerKey: string, targetOwnerKey: string, name: string) {
  await database()
    .insert(contactsTable)
    .values({
      id,
      ownerKey,
      targetOwnerKey,
      name,
      aliases: [],
      knownAs: "Me",
      createdAt: new Date(1_000),
      updatedAt: new Date(1_000),
    });
}

// update-contact as the model calls it, for the owner
async function update(ownerKey: string, args: unknown) {
  const result = await updateContact
    .createAgentTool({
      conversationKey: ownerKey,
      ownerKey,
      settings: DefaultConfigRecord,
      trace: { turnId: "test", chatId: undefined, platform: undefined },
      events: testEventRequester,
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", args);
  await EventBus.instance.idle();
  return result;
}

async function rows() {
  return database()
    .select({
      id: contactsTable.id,
      ownerKey: contactsTable.ownerKey,
      targetOwnerKey: contactsTable.targetOwnerKey,
      name: contactsTable.name,
      aliases: contactsTable.aliases,
    })
    .from(contactsTable)
    .orderBy(asc(contactsTable.id));
}

async function clear() {
  await database().delete(contactsTable);
  await database().delete(contactLinkCodesTable);
}

beforeEach(async () => {
  await resetEventTables();
  await clear();
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(ContactsService, { _instance: undefined });
  ContactsService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  await clear();
});

describe("ContactsService", () => {
  test("update-contact renames a contact and replaces its aliases", async () => {
    await store("c1", "account:cezary", "account:wiktoria", "Wiktoria");

    const result = await update("account:cezary", { contactId: "c1", aliases: ["Wika", " wice "] });
    await update("account:cezary", { contactId: "c1", name: "Wiki" });

    expect(result?.details).toEqual({ id: "c1", name: "Wiktoria", aliases: ["Wika", "wice"] });
    expect(await ContactsService.instance.list("account:cezary")).toMatchObject([
      { id: "c1", name: "Wiki", aliases: ["Wika", "wice"] },
    ]);
  });

  test("one owner cannot edit another owner's contact", async () => {
    await store("c1", "account:cezary", "account:wiktoria", "Wiktoria");

    const result = await update("account:ola", { contactId: "c1", name: "Mine" });

    expect(result?.details).toEqual({ errorCode: "contact-not-found" });

    expect((await rows())[0]?.name).toBe("Wiktoria");
  });

  test("update-contact refuses a name the owner uses for another contact", async () => {
    await store("c1", "account:cezary", "account:wiktoria", "Wiktoria");
    await store("c2", "account:cezary", "account:ola", "Ola");

    const result = await update("account:cezary", { contactId: "c2", name: "WIKTORIA" });

    expect(result?.details).toEqual({ errorCode: "contact-name-taken" });

    expect((await rows()).map((row) => row.name)).toEqual(["Wiktoria", "Ola"]);
  });

  test("contacts and codes follow an address linked to an account", async () => {
    const chatKey = "signal:+100";
    const ownerKey = "account:cezary";
    // the address's own contacts: one the account already has, one it lacks, and one at the account
    await store("a1", chatKey, "account:wiktoria", "Wiktoria");
    await store("a2", chatKey, "account:ola", "Ola");
    await store("a3", chatKey, ownerKey, "Me at home");
    await store("b1", ownerKey, "account:wiktoria", "Wika");
    // other owners' contacts at the address: one with a contact at the account already
    await store("d1", "account:wiktoria", chatKey, "Cezary");
    await store("e1", "account:ola", chatKey, "Czarek");
    await store("e2", "account:ola", ownerKey, "Cezary");
    await database()
      .insert(contactLinkCodesTable)
      .values({ code: "ABCDEFGH", ownerKey: chatKey, name: "Ola", expiresAt: new Date() });

    await EventBus.instance.publish({
      type: EEventType.IdentityLinkQuiet,
      source: "test",
      key: chatKey,
      trace: { turnId: "test:link", chatId: chatKey, platform: EMessagePlatform.Signal },
      payload: {
        accountId: "cezary",
        channel: EMessagePlatform.Signal,
        address: "+100",
        chatKey,
        conversationKey: "bella:cezary",
        ownerKey,
      },
      causationId: undefined,
      dedupeKey: undefined,
    });
    await EventBus.instance.idle();

    expect(await rows()).toEqual([
      {
        id: "a2",
        ownerKey,
        targetOwnerKey: "account:ola",
        name: "Ola",
        aliases: [],
      },
      { id: "b1", ownerKey, targetOwnerKey: "account:wiktoria", name: "Wika", aliases: [] },
      {
        id: "d1",
        ownerKey: "account:wiktoria",
        targetOwnerKey: ownerKey,
        name: "Cezary",
        aliases: [],
      },
      { id: "e2", ownerKey: "account:ola", targetOwnerKey: ownerKey, name: "Cezary", aliases: [] },
    ]);
    expect(
      (await database().select().from(contactLinkCodesTable)).map((code) => code.ownerKey),
    ).toEqual([ownerKey]);
    const moved = await database()
      .select({ payload: eventsTable.payload })
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.IdentityLinkMoved));
    expect(moved).toEqual([
      { payload: expect.objectContaining({ owner: EIdentityLinkOwner.Contacts }) },
    ]);
  });
});
