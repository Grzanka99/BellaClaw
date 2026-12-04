import {
  factsTable,
  findOwnedConversation,
  listConversations,
  listHistory,
  listLists,
  type THistoryCursor,
  type THistoryMessage,
  type TListedConversation,
  type TOwnedConversation,
} from "@bellaclaw/database";
import type { TListSnapshot, TOption } from "@bellaclaw/shared";
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import type { TFact } from "./fact-graph";

export type TChatReader = {
  // the owner's live facts
  listFacts(ownerKey: string): Promise<TFact[]>;
  // the conversation's revisions when it belongs to the account, by the rule the assistant
  // checks too. account: the keys the assistant names for the account
  findConversation(
    conversationKey: string,
    account: { conversationKey: string; ownerKey: string },
  ): Promise<TOption<TOwnedConversation>>;
  // the account's conversations for the app's home: its Bella conversation, then its plain chats
  listConversations(account: {
    conversationKey: string;
    ownerKey: string;
  }): Promise<TListedConversation[]>;
  // what the app shows of a conversation, oldest first
  listHistory(
    conversationKey: string,
    cursor: TOption<THistoryCursor>,
    limit: number,
  ): Promise<THistoryMessage[]>;
  // the owner's lists that have not ended at now (epoch ms), oldest first, items by position
  listLists(ownerKey: string, now: number): Promise<TListSnapshot[]>;
};

// NOTE: the assistant's database. The gateway only reads it; writes go through the internal API.
export function createChatReader(url: string, authToken: string): TChatReader {
  const db = drizzle({ connection: { url, authToken } });

  return {
    findConversation: (conversationKey, account) =>
      findOwnedConversation(db, conversationKey, account),

    listConversations: (account) => listConversations(db, account),

    listHistory: (conversationKey, cursor, limit) =>
      listHistory(db, conversationKey, cursor, limit),

    async listLists(ownerKey, now) {
      const lists = await listLists(db, ownerKey);

      return lists.filter((list) => list.expiresAt === null || list.expiresAt > now);
    },

    async listFacts(ownerKey) {
      const rows = await db
        .select({
          id: factsTable.id,
          text: factsTable.text,
          createdAt: factsTable.createdAt,
          embedding: factsTable.embedding,
        })
        .from(factsTable)
        .where(
          and(
            eq(factsTable.chatId, ownerKey),
            isNull(factsTable.supersededBy),
            isNull(factsTable.forgottenAt),
          ),
        )
        .orderBy(factsTable.id);

      return rows.map((row) => ({ ...row, createdAt: row.createdAt.getTime() }));
    },
  };
}
