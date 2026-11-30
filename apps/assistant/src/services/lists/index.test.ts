import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  contactsTable,
  EEventType,
  eventDeliveriesTable,
  eventsTable,
  listItemsTable,
  listMembersTable,
  listsTable,
} from "@bellaclaw/database";
import {
  CONTACT_NOT_FOUND,
  ITEM_NOT_FOUND,
  LIST_NOT_FOUND,
  LIST_OWNER_ONLY,
  type TListOperation,
  type TListSnapshot,
} from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { ERejectionCode, type TEventPayloads } from "../events/catalog";
import { withEventContext } from "../events/test-utils";
import { EIdentityLinkOwner } from "../identity/schema";
import { EMessagePlatform } from "../messaging/types";
import { ListsService } from ".";

const OWNER = "account:owner";

function reset() {
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(ListsService, { _instance: undefined });
}

async function clearLists() {
  const db = DatabaseConnector.instance.database;
  await db.delete(listItemsTable);
  await db.delete(listsTable);
  await db.delete(listMembersTable);
  await db.delete(contactsTable);
}

async function payloads<T extends EEventType>(type: T) {
  const rows = await DatabaseConnector.instance.database
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, type));
  return rows.map((event) => event.payload as TEventPayloads[T]);
}

// the tools' path: request lists.update.requested on the owner's lane and return the outcome
async function update(operations: TListOperation[], ownerKey = OWNER) {
  const changed = await withEventContext((ctx) =>
    ctx.request(
      EEventType.ListsUpdateRequested,
      { ownerKey, operations },
      { outcome: EEventType.ListsChanged, step: undefined, key: ownerKey, timeoutMs: undefined },
    ),
  );
  await EventBus.instance.idle();
  return changed.payload;
}

function texts(list: TListSnapshot | undefined) {
  return list?.items.map((item) => [item.text, item.position]);
}

async function createShopping() {
  const changed = await update([
    { op: "create_list", name: " Shopping ", items: ["milk", "eggs", "bread"] },
  ]);
  const list = changed.lists[0];

  if (list === undefined) {
    throw new Error("no list created");
  }

  return list;
}

beforeEach(async () => {
  reset();
  await resetEventTables();
  await clearLists();
  ListsService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  await clearLists();
  reset();
});

describe("ListsService", () => {
  test("creates a list with items, and the rows and the ack commit together", async () => {
    const list = await createShopping();

    expect(list.name).toBe("Shopping");
    expect(texts(list)).toEqual([
      ["milk", 0],
      ["eggs", 1],
      ["bread", 2],
    ]);
    expect(await ListsService.instance.list(OWNER)).toEqual([list]);
    expect(await ListsService.instance.list("account:other")).toEqual([]);

    const deliveries = await DatabaseConnector.instance.database
      .select({ status: eventDeliveriesTable.status })
      .from(eventDeliveriesTable)
      .innerJoin(eventsTable, eq(eventsTable.seq, eventDeliveriesTable.eventSeq))
      .where(eq(eventsTable.type, EEventType.ListsUpdateRequested));
    expect(deliveries).toEqual([{ status: "done" }]);
  });

  test("adds items at the end and at an index", async () => {
    const list = await createShopping();

    await update([{ op: "add_items", listId: list.id, items: ["butter"] }]);
    const changed = await update([
      { op: "add_items", listId: list.id, items: ["apples", "pears"], index: 1 },
    ]);

    expect(texts(changed.lists[0])).toEqual([
      ["milk", 0],
      ["apples", 1],
      ["pears", 2],
      ["eggs", 3],
      ["bread", 4],
      ["butter", 5],
    ]);
  });

  test("ticks, unticks and renames an item, and bumps the list", async () => {
    const list = await createShopping();
    const eggs = list.items[1]?.id ?? "";

    let changed = await update([{ op: "update_item", itemId: eggs, done: true }]);
    expect(changed.lists[0]?.items[1]).toMatchObject({ text: "eggs", done: true });
    expect(changed.lists[0]?.updatedAt).toBeGreaterThanOrEqual(list.updatedAt);

    changed = await update([
      { op: "update_item", itemId: eggs, done: false },
      { op: "update_item", itemId: eggs, text: "12 eggs" },
    ]);
    expect(changed.lists[0]?.items[1]).toMatchObject({ text: "12 eggs", done: false });
  });

  test("a list finishes once: ticking its last open item emits list.finished, unticking and ticking again does not", async () => {
    const list = await createShopping();
    const [milk, eggs, bread] = list.items.map((item) => item.id);
    const finished = async () =>
      (
        await DatabaseConnector.instance.database
          .select()
          .from(eventsTable)
          .where(eq(eventsTable.type, EEventType.ListFinished))
      ).map((event) => event.payload);

    await update([
      { op: "update_item", itemId: milk ?? "", done: true },
      { op: "update_item", itemId: eggs ?? "", done: true },
    ]);
    expect(await finished()).toEqual([]);

    await update([{ op: "update_item", itemId: bread ?? "", done: true }]);
    const [first] = await finished();
    expect(first).toEqual({
      ownerKey: OWNER,
      listId: list.id,
      name: "Shopping",
      total: 3,
      finishedAt: expect.any(Number),
    });

    await update([{ op: "update_item", itemId: bread ?? "", done: false }]);
    await update([{ op: "update_item", itemId: bread ?? "", done: true }]);
    expect(await finished()).toHaveLength(1);
  });

  test("moves an item down and up, keeping positions dense", async () => {
    const list = await createShopping();
    const milk = list.items[0]?.id ?? "";
    const bread = list.items[2]?.id ?? "";

    let changed = await update([{ op: "move_item", itemId: milk, toIndex: 99 }]);
    expect(texts(changed.lists[0])).toEqual([
      ["eggs", 0],
      ["bread", 1],
      ["milk", 2],
    ]);

    changed = await update([{ op: "move_item", itemId: bread, toIndex: 0 }]);
    expect(texts(changed.lists[0])).toEqual([
      ["bread", 0],
      ["eggs", 1],
      ["milk", 2],
    ]);
  });

  test("deletes an item, keeping positions dense", async () => {
    const list = await createShopping();

    const changed = await update([{ op: "delete_item", itemId: list.items[0]?.id ?? "" }]);

    expect(texts(changed.lists[0])).toEqual([
      ["eggs", 0],
      ["bread", 1],
    ]);
  });

  test("renames and deletes a list with its items", async () => {
    const list = await createShopping();

    const renamed = await update([{ op: "rename_list", listId: list.id, name: "Groceries" }]);
    expect(renamed.lists[0]?.name).toBe("Groceries");

    const deleted = await update([{ op: "delete_list", listId: list.id }]);
    expect(deleted).toEqual({ ownerKey: OWNER, lists: [], deletedListIds: [list.id] });
    expect(await ListsService.instance.list(OWNER)).toEqual([]);
    expect(await DatabaseConnector.instance.database.select().from(listItemsTable)).toEqual([]);
  });

  test("creates a list with an end time, then sets and clears it", async () => {
    const created = await update([{ op: "create_list", name: "Trip", expiresAt: 1_000 }]);
    const list = created.lists[0];
    expect(list?.expiresAt).toBe(1_000);

    const set = await update([{ op: "set_expiry", listId: list?.id ?? "", expiresAt: 2_000 }]);
    expect(set.lists[0]?.expiresAt).toBe(2_000);

    const cleared = await update([{ op: "set_expiry", listId: list?.id ?? "", expiresAt: null }]);
    expect(cleared.lists[0]?.expiresAt).toBeNull();
    expect(await ListsService.instance.list(OWNER)).toEqual(cleared.lists);
  });

  test("rejects another owner's list and item, and writes nothing of the batch", async () => {
    const foreign = await update([{ op: "create_list", name: "Theirs", items: ["x"] }], "other");
    const foreignList = foreign.lists[0];
    const before = await ListsService.instance.list(OWNER);

    const listRejected = update([
      { op: "create_list", name: "Mine" },
      { op: "rename_list", listId: foreignList?.id ?? "", name: "Stolen" },
    ]);
    await expect(listRejected).rejects.toMatchObject({
      code: ERejectionCode.Invalid,
      errorCode: LIST_NOT_FOUND,
    });

    const itemRejected = update([
      { op: "update_item", itemId: foreignList?.items[0]?.id ?? "", done: true },
    ]);
    await expect(itemRejected).rejects.toMatchObject({
      code: ERejectionCode.Invalid,
      errorCode: ITEM_NOT_FOUND,
    });
    await EventBus.instance.idle();

    expect(await ListsService.instance.list(OWNER)).toEqual(before);
    expect(await ListsService.instance.list("other")).toEqual(foreign.lists);
  });

  test("on a link, moves the address's lists to the account with their items and ids, and keeps the account's own", async () => {
    const chatKey = "signal:+100";
    const own = await createShopping();
    const moving = (
      await update([{ op: "create_list", name: "Shopping", items: ["tea"] }], chatKey)
    ).lists;
    const keys = {
      accountId: "owner",
      channel: EMessagePlatform.Signal,
      address: "+100",
      chatKey,
      conversationKey: "bella:owner",
      ownerKey: OWNER,
    };

    await EventBus.instance.publish({
      type: EEventType.IdentityLinkQuiet,
      source: "test",
      key: chatKey,
      trace: { turnId: "test:link", chatId: chatKey, platform: undefined },
      payload: keys,
      causationId: undefined,
      dedupeKey: undefined,
    });
    await EventBus.instance.idle();

    expect(await ListsService.instance.list(chatKey)).toEqual([]);
    expect(await ListsService.instance.list(OWNER)).toEqual([own, ...moving]);
    const db = DatabaseConnector.instance.database;
    const payloads = async (type: EEventType) =>
      (await db.select().from(eventsTable).where(eq(eventsTable.type, type))).map(
        (event) => event.payload,
      );
    expect(await payloads(EEventType.IdentityLinkMoved)).toEqual([
      { ...keys, owner: EIdentityLinkOwner.Lists },
    ]);
    expect((await payloads(EEventType.ListsChanged)).at(-1)).toEqual({
      ownerKey: OWNER,
      lists: moving,
      deletedListIds: [],
    });
  });
});

describe("shared lists", () => {
  const MEMBER = "account:wika";
  const STRANGER = "account:stranger";

  async function addContact(id: string, ownerKey: string, targetOwnerKey: string, name: string) {
    await DatabaseConnector.instance.database.insert(contactsTable).values({
      id,
      ownerKey,
      targetOwnerKey,
      name,
      aliases: [],
      knownAs: "Cezary",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  async function createShared() {
    await addContact("c-wika", OWNER, MEMBER, "Wiktoria");
    const changed = await update([
      { op: "create_list", name: "Zakupy", items: ["mleko", "chleb"], shareWith: ["c-wika"] },
    ]);
    const list = changed.lists[0];

    if (list === undefined) {
      throw new Error("no list created");
    }

    return list;
  }

  test("the creator shares a new list with a contact; both see it by their own names and both get lists.changed", async () => {
    const list = await createShared();

    expect(list).toMatchObject({ sharedWith: ["Wiktoria"], sharedBy: null });
    expect(await ListsService.instance.list(MEMBER)).toEqual([
      { ...list, sharedWith: [], sharedBy: "Cezary" },
    ]);
    expect(await ListsService.instance.list(STRANGER)).toEqual([]);
    const changed = await payloads(EEventType.ListsChanged);
    expect(changed.map((payload) => payload.ownerKey)).toEqual([OWNER, MEMBER]);
  });

  test("a member adds and ticks items, the creator sees them, and both are told and see it finished", async () => {
    const list = await createShared();
    const [mleko, chleb] = list.items.map((item) => item.id);

    const added = await update([{ op: "add_items", listId: list.id, items: ["masło"] }], MEMBER);
    expect(added.ownerKey).toBe(MEMBER);
    expect(texts(added.lists[0])).toEqual([
      ["mleko", 0],
      ["chleb", 1],
      ["masło", 2],
    ]);
    const masło = added.lists[0]?.items[2]?.id ?? "";

    await update(
      [mleko, chleb, masło].map((itemId) => ({
        op: "update_item" as const,
        itemId: itemId ?? "",
        done: true,
      })),
      MEMBER,
    );

    const [own] = await ListsService.instance.list(OWNER);
    expect(own?.items.map((item) => [item.text, item.done])).toEqual([
      ["mleko", true],
      ["chleb", true],
      ["masło", true],
    ]);
    const changed = await payloads(EEventType.ListsChanged);
    expect(changed.slice(-2).map((payload) => payload.ownerKey)).toEqual([MEMBER, OWNER]);
    const finished = await payloads(EEventType.ListFinished);
    expect(finished.map((payload) => payload.ownerKey)).toEqual([OWNER, MEMBER]);
  });

  test("a member cannot delete, rename, change the end time or the sharing; a stranger cannot read or change it", async () => {
    const list = await createShared();
    await addContact("c-stranger", MEMBER, STRANGER, "Obcy");

    for (const operation of [
      { op: "delete_list", listId: list.id },
      { op: "rename_list", listId: list.id, name: "Moje" },
      { op: "set_expiry", listId: list.id, expiresAt: 1_000 },
      { op: "share_list", listId: list.id, contactId: "c-stranger" },
      { op: "unshare_list", listId: list.id, contactId: "c-stranger" },
    ] satisfies TListOperation[]) {
      await expect(update([operation], MEMBER)).rejects.toMatchObject({
        code: ERejectionCode.Invalid,
        errorCode: LIST_OWNER_ONLY,
      });
    }

    await expect(
      update([{ op: "add_items", listId: list.id, items: ["x"] }], STRANGER),
    ).rejects.toMatchObject({ errorCode: LIST_NOT_FOUND });
    await expect(
      update([{ op: "update_item", itemId: list.items[0]?.id ?? "", done: true }], STRANGER),
    ).rejects.toMatchObject({ errorCode: ITEM_NOT_FOUND });
    await EventBus.instance.idle();

    expect(await ListsService.instance.list(STRANGER)).toEqual([]);
    expect(await ListsService.instance.list(OWNER)).toEqual([list]);
  });

  test("sharing with a contact the caller does not hold is rejected", async () => {
    const list = await createShared();
    await addContact("c-theirs", STRANGER, MEMBER, "Wika");

    await expect(
      update([{ op: "share_list", listId: list.id, contactId: "c-theirs" }]),
    ).rejects.toMatchObject({ errorCode: CONTACT_NOT_FOUND });
    await expect(
      update([{ op: "create_list", name: "Inna", shareWith: ["c-theirs"] }]),
    ).rejects.toMatchObject({ errorCode: CONTACT_NOT_FOUND });
  });

  test("after unsharing the member no longer sees the list and is told it is gone; so after a delete", async () => {
    const list = await createShared();

    const unshared = await update([{ op: "unshare_list", listId: list.id, contactId: "c-wika" }]);
    expect(unshared.lists[0]?.sharedWith).toEqual([]);
    expect(await ListsService.instance.list(MEMBER)).toEqual([]);
    expect((await payloads(EEventType.ListsChanged)).at(-1)).toEqual({
      ownerKey: MEMBER,
      lists: [],
      deletedListIds: [list.id],
    });

    await update([{ op: "share_list", listId: list.id, contactId: "c-wika" }]);
    expect(await ListsService.instance.list(MEMBER)).toHaveLength(1);
    await update([{ op: "delete_list", listId: list.id }]);
    expect((await payloads(EEventType.ListsChanged)).at(-1)).toEqual({
      ownerKey: MEMBER,
      lists: [],
      deletedListIds: [list.id],
    });
    expect(await DatabaseConnector.instance.database.select().from(listMembersTable)).toEqual([]);
  });

  test("on a link, the address's memberships move to the account; one that would duplicate or equal the owner is dropped", async () => {
    const chatKey = "signal:+200";
    await addContact("c-address", OWNER, chatKey, "Wiktoria");
    await addContact("c-wika", OWNER, MEMBER, "Wika");
    const moved = (await update([{ op: "create_list", name: "Moved", shareWith: ["c-address"] }]))
      .lists[0];
    const duplicate = (
      await update([{ op: "create_list", name: "Both", shareWith: ["c-address", "c-wika"] }])
    ).lists[0];
    const own = (await update([{ op: "create_list", name: "Own" }], MEMBER)).lists[0];
    await addContact("c-back", MEMBER, chatKey, "Telefon");
    await update([{ op: "share_list", listId: own?.id ?? "", contactId: "c-back" }], MEMBER);

    await EventBus.instance.publish({
      type: EEventType.IdentityLinkQuiet,
      source: "test",
      key: chatKey,
      trace: { turnId: "test:link", chatId: chatKey, platform: undefined },
      payload: {
        accountId: "wika",
        channel: EMessagePlatform.Signal,
        address: "+200",
        chatKey,
        conversationKey: "bella:wika",
        ownerKey: MEMBER,
      },
      causationId: undefined,
      dedupeKey: undefined,
    });
    await EventBus.instance.idle();

    const members = await DatabaseConnector.instance.database
      .select({ listId: listMembersTable.listId, memberKey: listMembersTable.memberKey })
      .from(listMembersTable);
    expect(members).toHaveLength(2);
    expect(members).toContainEqual({ listId: moved?.id ?? "", memberKey: MEMBER });
    expect(members).toContainEqual({ listId: duplicate?.id ?? "", memberKey: MEMBER });
    expect((await ListsService.instance.list(MEMBER)).map((list) => list.name).sort()).toEqual([
      "Both",
      "Moved",
      "Own",
    ]);
  });
});
