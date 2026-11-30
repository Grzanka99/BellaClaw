import {
  contactsTable,
  EEventType,
  findLists,
  listAccessibleBy,
  listItemsTable,
  listLists,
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
import { and, eq, gt, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { DatabaseConnector, type TDatabaseTransaction } from "../database";
import { commandFailed, ESubscriptionMode, EventBus } from "../events";
import { ERejectionCode } from "../events/catalog";
import { EIdentityLinkOwner } from "../identity/schema";

// an operation that names a list, an item or a contact the owner does not hold, or that only the
// list's owner may make; it rolls the batch back
class ListsRejection extends Error {
  public constructor(
    public readonly errorCode: string,
    message: string,
  ) {
    super(message);
  }
}

// revokedListIds: by person, the lists a member lost by an unshare or a delete
type TApplied = {
  touchedListIds: Set<string>;
  deletedListIds: Set<string>;
  revokedListIds: Map<string, Set<string>>;
};

export class ListsService {
  private static _instance: ListsService;

  private constructor() {}

  public static get instance() {
    if (!ListsService._instance) {
      ListsService._instance = new ListsService();
    }

    return ListsService._instance;
  }

  public setup(): void {
    EventBus.instance.subscribe({
      consumer: "lists",
      type: EEventType.ListsUpdateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { ownerKey, operations } = event.payload;

        try {
          await ctx.complete(async (tx, emit) => {
            const applied = await this.apply(tx, ownerKey, operations);
            const touchedListIds = [...applied.touchedListIds];
            const audiences = await this.audiences(tx, touchedListIds);
            const lists = await findLists(tx, ownerKey, touchedListIds);
            // NOTE: the requester's own view first: a request settles on the first lists.changed
            // it caused. Every other person who can access a touched list, or lost one, gets theirs
            emit(
              EEventType.ListsChanged,
              { ownerKey, lists, deletedListIds: [...applied.deletedListIds] },
              undefined,
              undefined,
            );
            const others = new Set([...audiences.values()].flat());

            for (const person of applied.revokedListIds.keys()) {
              others.add(person);
            }

            others.delete(ownerKey);

            for (const person of others) {
              emit(
                EEventType.ListsChanged,
                {
                  ownerKey: person,
                  lists: await findLists(tx, person, touchedListIds),
                  deletedListIds: [...(applied.revokedListIds.get(person) ?? [])],
                },
                person,
                undefined,
              );
            }

            // NOTE: a list is finished the first time a change leaves it with items, every one
            // done; finishedAt makes it once only, so unticking and finishing again is no second finish
            const finishedAt = new Date();

            for (const list of lists) {
              if (list.items.length === 0 || list.items.some((item) => !item.done)) {
                continue;
              }

              const marked = await tx
                .update(listsTable)
                .set({ finishedAt })
                .where(and(eq(listsTable.id, list.id), isNull(listsTable.finishedAt)))
                .returning({ id: listsTable.id });

              if (marked.length === 0) {
                continue;
              }

              for (const person of audiences.get(list.id) ?? []) {
                emit(
                  EEventType.ListFinished,
                  {
                    ownerKey: person,
                    listId: list.id,
                    name: list.name,
                    total: list.items.length,
                    finishedAt: finishedAt.getTime(),
                  },
                  `${list.id}|${person}`,
                  undefined,
                );
              }
            }
          });
        } catch (error) {
          await ctx.complete(async (_tx, emit) => {
            if (error instanceof ListsRejection) {
              emit(
                EEventType.CommandRejected,
                {
                  commandType: event.type,
                  code: ERejectionCode.Invalid,
                  message: error.message,
                  errorCode: error.errorCode,
                },
                undefined,
                undefined,
              );
              return;
            }

            emit(
              EEventType.CommandRejected,
              commandFailed(event.type, error),
              undefined,
              undefined,
            );
          });
        }
      },
    });
    // NOTE: every list of the address goes to the account with its ids; two lists may share a name.
    // The address's memberships follow; one on a list the account owns, or is already a member of,
    // is dropped, as is the account's membership of a list it now owns
    EventBus.instance.subscribe({
      consumer: "lists",
      type: EEventType.IdentityLinkQuiet,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000],
      handler: async (event, ctx) => {
        const { chatKey, ownerKey } = event.payload;

        await ctx.complete(async (tx, emit) => {
          const moving = await tx
            .select({ id: listsTable.id })
            .from(listsTable)
            .where(eq(listsTable.ownerKey, chatKey));
          await tx.update(listsTable).set({ ownerKey }).where(eq(listsTable.ownerKey, chatKey));
          await tx
            .delete(listMembersTable)
            .where(
              and(
                inArray(listMembersTable.memberKey, [chatKey, ownerKey]),
                inArray(
                  listMembersTable.listId,
                  tx
                    .select({ id: listsTable.id })
                    .from(listsTable)
                    .where(eq(listsTable.ownerKey, ownerKey)),
                ),
              ),
            );
          await tx
            .delete(listMembersTable)
            .where(
              and(
                eq(listMembersTable.memberKey, chatKey),
                inArray(
                  listMembersTable.listId,
                  tx
                    .select({ listId: listMembersTable.listId })
                    .from(listMembersTable)
                    .where(eq(listMembersTable.memberKey, ownerKey)),
                ),
              ),
            );
          const joined = await tx
            .update(listMembersTable)
            .set({ memberKey: ownerKey })
            .where(eq(listMembersTable.memberKey, chatKey))
            .returning({ id: listMembersTable.listId });
          emit(
            EEventType.IdentityLinkMoved,
            { ...event.payload, owner: EIdentityLinkOwner.Lists },
            undefined,
            undefined,
          );

          if (moving.length > 0 || joined.length > 0) {
            const lists = await findLists(
              tx,
              ownerKey,
              [...moving, ...joined].map((list) => list.id),
            );
            emit(
              EEventType.ListsChanged,
              { ownerKey, lists, deletedListIds: [] },
              undefined,
              undefined,
            );
          }
        });
      },
    });
  }

  public async list(ownerKey: string): Promise<TListSnapshot[]> {
    return DatabaseConnector.instance.run((db) => listLists(db, ownerKey));
  }

  // applies the operations in order; throws ListsRejection at the first one naming a list, item or
  // contact the owner does not hold, or one only the list's owner may make. Positions stay dense
  // from 0
  private async apply(
    tx: TDatabaseTransaction,
    ownerKey: string,
    operations: TListOperation[],
  ): Promise<TApplied> {
    const now = new Date();
    const applied: TApplied = {
      touchedListIds: new Set(),
      deletedListIds: new Set(),
      revokedListIds: new Map(),
    };
    const touch = async (listId: string) => {
      await tx.update(listsTable).set({ updatedAt: now }).where(eq(listsTable.id, listId));
      applied.touchedListIds.add(listId);
    };
    const revoke = (memberKey: string, listId: string) => {
      const revoked = applied.revokedListIds.get(memberKey) ?? new Set<string>();
      revoked.add(listId);
      applied.revokedListIds.set(memberKey, revoked);
    };

    for (const operation of operations) {
      if (operation.op === "create_list") {
        const listId = Bun.randomUUIDv7();
        let expiresAt: Date | null = null;

        if (operation.expiresAt !== undefined && operation.expiresAt !== null) {
          expiresAt = new Date(operation.expiresAt);
        }

        await tx.insert(listsTable).values({
          id: listId,
          ownerKey,
          name: operation.name,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        });
        await this.insertItems(tx, listId, operation.items ?? [], 0, now);

        for (const contactId of operation.shareWith ?? []) {
          await this.share(tx, ownerKey, listId, contactId, now);
        }

        applied.touchedListIds.add(listId);
      } else if (operation.op === "share_list") {
        await this.ownedList(tx, ownerKey, operation.listId);
        await this.share(tx, ownerKey, operation.listId, operation.contactId, now);
        await touch(operation.listId);
      } else if (operation.op === "unshare_list") {
        await this.ownedList(tx, ownerKey, operation.listId);
        const contact = await this.contact(tx, ownerKey, operation.contactId);
        const removed = await tx
          .delete(listMembersTable)
          .where(
            and(
              eq(listMembersTable.listId, operation.listId),
              eq(listMembersTable.memberKey, contact.targetOwnerKey),
            ),
          )
          .returning({ memberKey: listMembersTable.memberKey });

        for (const member of removed) {
          revoke(member.memberKey, operation.listId);
        }

        await touch(operation.listId);
      } else if (operation.op === "rename_list") {
        await this.ownedList(tx, ownerKey, operation.listId);
        await tx
          .update(listsTable)
          .set({ name: operation.name })
          .where(eq(listsTable.id, operation.listId));
        await touch(operation.listId);
      } else if (operation.op === "set_expiry") {
        await this.ownedList(tx, ownerKey, operation.listId);
        let expiresAt: Date | null = null;

        if (operation.expiresAt !== null) {
          expiresAt = new Date(operation.expiresAt);
        }

        await tx.update(listsTable).set({ expiresAt }).where(eq(listsTable.id, operation.listId));
        await touch(operation.listId);
      } else if (operation.op === "delete_list") {
        await this.ownedList(tx, ownerKey, operation.listId);
        const removed = await tx
          .delete(listMembersTable)
          .where(eq(listMembersTable.listId, operation.listId))
          .returning({ memberKey: listMembersTable.memberKey });

        for (const member of removed) {
          revoke(member.memberKey, operation.listId);
        }

        await tx.delete(listItemsTable).where(eq(listItemsTable.listId, operation.listId));
        await tx.delete(listsTable).where(eq(listsTable.id, operation.listId));
        applied.touchedListIds.delete(operation.listId);
        applied.deletedListIds.add(operation.listId);
      } else if (operation.op === "add_items") {
        await this.accessibleList(tx, ownerKey, operation.listId);
        const count = await tx.$count(listItemsTable, eq(listItemsTable.listId, operation.listId));
        let index = count;

        if (operation.index !== undefined && operation.index < count) {
          index = operation.index;
        }

        await tx
          .update(listItemsTable)
          .set({ position: sql`${listItemsTable.position} + ${operation.items.length}` })
          .where(
            and(eq(listItemsTable.listId, operation.listId), gte(listItemsTable.position, index)),
          );
        await this.insertItems(tx, operation.listId, operation.items, index, now);
        await touch(operation.listId);
      } else if (operation.op === "update_item") {
        const item = await this.accessibleItem(tx, ownerKey, operation.itemId);
        await tx
          .update(listItemsTable)
          .set({ text: operation.text, done: operation.done, updatedAt: now })
          .where(eq(listItemsTable.id, operation.itemId));
        await touch(item.listId);
      } else if (operation.op === "move_item") {
        const item = await this.accessibleItem(tx, ownerKey, operation.itemId);
        const count = await tx.$count(listItemsTable, eq(listItemsTable.listId, item.listId));
        let toIndex = count - 1;

        if (operation.toIndex < toIndex) {
          toIndex = operation.toIndex;
        }

        if (toIndex > item.position) {
          await tx
            .update(listItemsTable)
            .set({ position: sql`${listItemsTable.position} - 1` })
            .where(
              and(
                eq(listItemsTable.listId, item.listId),
                gt(listItemsTable.position, item.position),
                lte(listItemsTable.position, toIndex),
              ),
            );
        } else if (toIndex < item.position) {
          await tx
            .update(listItemsTable)
            .set({ position: sql`${listItemsTable.position} + 1` })
            .where(
              and(
                eq(listItemsTable.listId, item.listId),
                gte(listItemsTable.position, toIndex),
                lt(listItemsTable.position, item.position),
              ),
            );
        }

        await tx
          .update(listItemsTable)
          .set({ position: toIndex })
          .where(eq(listItemsTable.id, operation.itemId));
        await touch(item.listId);
      } else {
        const item = await this.accessibleItem(tx, ownerKey, operation.itemId);
        await tx.delete(listItemsTable).where(eq(listItemsTable.id, operation.itemId));
        await tx
          .update(listItemsTable)
          .set({ position: sql`${listItemsTable.position} - 1` })
          .where(
            and(eq(listItemsTable.listId, item.listId), gt(listItemsTable.position, item.position)),
          );
        await touch(item.listId);
      }
    }

    return applied;
  }

  // texts: inserted in order from position index on; the caller has made room
  private async insertItems(
    tx: TDatabaseTransaction,
    listId: string,
    texts: string[],
    index: number,
    now: Date,
  ): Promise<void> {
    if (texts.length === 0) {
      return;
    }

    await tx.insert(listItemsTable).values(
      texts.map((text, offset) => ({
        id: Bun.randomUUIDv7(),
        listId,
        text,
        done: false,
        position: index + offset,
        createdAt: now,
        updatedAt: now,
      })),
    );
  }

  // the people who can access each list: its owner, then its members
  private async audiences(
    tx: TDatabaseTransaction,
    listIds: string[],
  ): Promise<Map<string, string[]>> {
    const audiences = new Map<string, string[]>();
    const lists = await tx
      .select({ id: listsTable.id, ownerKey: listsTable.ownerKey })
      .from(listsTable)
      .where(inArray(listsTable.id, listIds));
    const members = await tx
      .select({ listId: listMembersTable.listId, memberKey: listMembersTable.memberKey })
      .from(listMembersTable)
      .where(inArray(listMembersTable.listId, listIds));

    for (const list of lists) {
      audiences.set(list.id, [
        list.ownerKey,
        ...members.filter((member) => member.listId === list.id).map((member) => member.memberKey),
      ]);
    }

    return audiences;
  }

  // makes the person of the owner's contact a member of the list; one already a member stays
  private async share(
    tx: TDatabaseTransaction,
    ownerKey: string,
    listId: string,
    contactId: string,
    now: Date,
  ): Promise<void> {
    const contact = await this.contact(tx, ownerKey, contactId);
    await tx
      .insert(listMembersTable)
      .values({
        listId,
        memberKey: contact.targetOwnerKey,
        sharedByName: contact.knownAs,
        createdAt: now,
      })
      .onConflictDoNothing();
  }

  private async contact(tx: TDatabaseTransaction, ownerKey: string, contactId: string) {
    const row = await tx
      .select({ targetOwnerKey: contactsTable.targetOwnerKey, knownAs: contactsTable.knownAs })
      .from(contactsTable)
      .where(and(eq(contactsTable.id, contactId), eq(contactsTable.ownerKey, ownerKey)))
      .get();

    if (row === undefined) {
      throw new ListsRejection(CONTACT_NOT_FOUND, `No contact ${contactId}`);
    }

    return row;
  }

  // a list the person owns or is a member of
  private async accessibleList(tx: TDatabaseTransaction, ownerKey: string, listId: string) {
    const row = await tx
      .select({ ownerKey: listsTable.ownerKey })
      .from(listsTable)
      .where(and(eq(listsTable.id, listId), listAccessibleBy(ownerKey)))
      .get();

    if (row === undefined) {
      throw new ListsRejection(LIST_NOT_FOUND, `No list ${listId}`);
    }

    return row;
  }

  // a list the person owns; a member is told only the owner may change it
  private async ownedList(tx: TDatabaseTransaction, ownerKey: string, listId: string) {
    const list = await this.accessibleList(tx, ownerKey, listId);

    if (list.ownerKey !== ownerKey) {
      throw new ListsRejection(
        LIST_OWNER_ONLY,
        `List ${listId} was shared with the user; only its creator can delete or rename it, change its end time or who it is shared with`,
      );
    }
  }

  // an item of a list the person owns or is a member of
  private async accessibleItem(tx: TDatabaseTransaction, ownerKey: string, itemId: string) {
    const row = await tx
      .select({ listId: listItemsTable.listId, position: listItemsTable.position })
      .from(listItemsTable)
      .innerJoin(listsTable, eq(listsTable.id, listItemsTable.listId))
      .where(and(eq(listItemsTable.id, itemId), listAccessibleBy(ownerKey)))
      .get();

    if (row === undefined) {
      throw new ListsRejection(ITEM_NOT_FOUND, `No item ${itemId}`);
    }

    return row;
  }
}
