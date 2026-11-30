import type { TListSnapshot, TOption } from "@bellaclaw/shared";
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { contactsTable, listItemsTable, listMembersTable, listsTable } from "./schema";

// the assistant's handle or transaction, or the gateway's read-only connection
type TReadHandle = Pick<BaseSQLiteDatabase<"async", unknown>, "select">;

// A list the person can read and change the items of: one they own or are a member of
export function listAccessibleBy(ownerKey: string): SQL {
  return sql`(${listsTable.ownerKey} = ${ownerKey} or ${listsTable.id} in (select ${listMembersTable.listId} from ${listMembersTable} where ${listMembersTable.memberKey} = ${ownerKey}))`;
}

// The lists the person owns or is a member of, oldest first, each with its items in order
export async function listLists(db: TReadHandle, ownerKey: string): Promise<TListSnapshot[]> {
  return findLists(db, ownerKey, undefined);
}

// The person's lists of the ids, or all their lists without ids, oldest first, as the person sees
// them. A list they neither own nor are a member of is left out
export async function findLists(
  db: TReadHandle,
  ownerKey: string,
  listIds: TOption<string[]>,
): Promise<TListSnapshot[]> {
  const conditions = [listAccessibleBy(ownerKey)];

  if (listIds !== undefined) {
    conditions.push(inArray(listsTable.id, listIds));
  }

  const lists = await db
    .select()
    .from(listsTable)
    .where(and(...conditions))
    .orderBy(asc(listsTable.createdAt), asc(listsTable.id));

  if (lists.length === 0) {
    return [];
  }

  const ids = lists.map((list) => list.id);
  const items = await db
    .select()
    .from(listItemsTable)
    .where(inArray(listItemsTable.listId, ids))
    .orderBy(asc(listItemsTable.position));
  // NOTE: a member's name for its owner's view is the owner's contact for that person
  const members = await db
    .select({
      listId: listMembersTable.listId,
      memberKey: listMembersTable.memberKey,
      sharedByName: listMembersTable.sharedByName,
      contactName: contactsTable.name,
    })
    .from(listMembersTable)
    .leftJoin(
      contactsTable,
      and(
        eq(contactsTable.ownerKey, ownerKey),
        eq(contactsTable.targetOwnerKey, listMembersTable.memberKey),
      ),
    )
    .where(inArray(listMembersTable.listId, ids))
    .orderBy(asc(listMembersTable.createdAt));

  return lists.map((list) => {
    const listMembers = members.filter((member) => member.listId === list.id);
    const sharedWith: string[] = [];
    let sharedBy: string | null = null;

    if (list.ownerKey === ownerKey) {
      for (const member of listMembers) {
        if (member.contactName !== null) {
          sharedWith.push(member.contactName);
        }
      }
    } else {
      sharedBy = listMembers.find((member) => member.memberKey === ownerKey)?.sharedByName ?? null;
    }

    return {
      id: list.id,
      name: list.name,
      expiresAt: list.expiresAt?.getTime() ?? null,
      sharedWith,
      sharedBy,
      createdAt: list.createdAt.getTime(),
      updatedAt: list.updatedAt.getTime(),
      items: items
        .filter((item) => item.listId === list.id)
        .map((item) => ({
          id: item.id,
          text: item.text,
          done: item.done,
          position: item.position,
        })),
    };
  });
}
