import type { TOption } from "@bellaclaw/shared";
import { and, eq } from "drizzle-orm";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { EResearchState } from "./enums";
import { researchRunsTable } from "./schema";

// the assistant's handle or transaction, or the gateway's read-only connection
type TReadHandle = Pick<BaseSQLiteDatabase<"async", unknown>, "select">;

export type TResearchRun = typeof researchRunsTable.$inferSelect;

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
