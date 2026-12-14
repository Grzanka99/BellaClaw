import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { EConversationKind, ECronJobStatus } from "./enums";
import { conversationsTable, cronEngineJobsTable } from "./schema";

// the assistant's handle or transaction, or the gateway's read-only connection
type TReadHandle = Pick<BaseSQLiteDatabase<"async", unknown>, "select">;

// a nagging reminder from its first fire until it stops. conversationKey: the chat it delivers
// to; nextRunAt, firstFiredAt: epoch ms; snoozed: its card is hidden until its next fire
export type TDueReminder = {
  id: number;
  conversationKey: string;
  title: string;
  nextRunAt: number;
  firstFiredAt: number;
  snoozed: boolean;
};

// The owner's due nagging reminders, by first fire. A reminder delivers to its agent's chat while
// that agent is listed, else to the owner's chat. account: the account's Bella conversation and
// owner key
export async function listDueReminders(
  db: TReadHandle,
  account: { conversationKey: string; ownerKey: string },
): Promise<TDueReminder[]> {
  const rows = await db
    .select()
    .from(cronEngineJobsTable)
    .where(
      and(
        eq(cronEngineJobsTable.scope, account.ownerKey),
        eq(cronEngineJobsTable.status, ECronJobStatus.Active),
        isNotNull(cronEngineJobsTable.nagEveryMinutes),
        isNotNull(cronEngineJobsTable.firstFiredAt),
      ),
    )
    .orderBy(asc(cronEngineJobsTable.firstFiredAt), asc(cronEngineJobsTable.id));
  const targets = rows.flatMap((row) => {
    if (row.targetConversationKey === null) {
      return [];
    }

    return [row.targetConversationKey];
  });
  const agents = new Set<string>();

  if (targets.length > 0) {
    const listed = await db
      .select({ conversationKey: conversationsTable.conversationKey })
      .from(conversationsTable)
      .where(
        and(
          inArray(conversationsTable.conversationKey, targets),
          eq(conversationsTable.kind, EConversationKind.Agent),
        ),
      );

    for (const agent of listed) {
      agents.add(agent.conversationKey);
    }
  }

  return rows.map((row) => {
    let conversationKey = account.conversationKey;

    if (row.targetConversationKey !== null && agents.has(row.targetConversationKey)) {
      conversationKey = row.targetConversationKey;
    }

    return {
      id: row.id,
      conversationKey,
      title: row.title ?? "",
      nextRunAt: row.nextRunAt.getTime(),
      firstFiredAt: row.firstFiredAt?.getTime() ?? 0,
      snoozed: row.snoozed,
    };
  });
}
