import type { TOption } from "@bellaclaw/shared";
import { and, desc, eq } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { EResearchState } from "./enums";
import { memoriesTable, researchRunsTable } from "./schema";

// the assistant's handle or transaction, or the gateway's read-only connection
type TReadHandle = Pick<BaseSQLiteDatabase<"async", unknown>, "select">;

export type TResearchRun = typeof researchRunsTable.$inferSelect;

// answerMessageId: the id of the transcript row that holds the run's delivered answer
export type TLatestResearch = { run: TResearchRun; answerMessageId: TOption<number> };

// The conversation's running research run, if any
export async function findRunningResearch(
  db: TReadHandle,
  conversationKey: string,
): Promise<TOption<TResearchRun>> {
  const rows = await db
    .select()
    .from(researchRunsTable)
    .where(
      and(
        eq(researchRunsTable.conversationKey, conversationKey),
        eq(researchRunsTable.state, EResearchState.Running),
      ),
    )
    .limit(1);

  return rows[0];
}

// The conversation's latest research run, by its start, with its answer's row once delivered
export async function findLatestResearch(
  db: TReadHandle,
  conversationKey: string,
): Promise<TOption<TLatestResearch>> {
  const [run] = await db
    .select()
    .from(researchRunsTable)
    .where(eq(researchRunsTable.conversationKey, conversationKey))
    .orderBy(desc(researchRunsTable.createdAt))
    .limit(1);

  if (run === undefined) {
    return undefined;
  }

  const [answer] = await db
    .select({ id: memoriesTable.id })
    .from(memoriesTable)
    .where(and(eq(memoriesTable.chatId, conversationKey), eq(memoriesTable.researchRunId, run.id)))
    .limit(1);

  return { run, answerMessageId: answer?.id };
}
