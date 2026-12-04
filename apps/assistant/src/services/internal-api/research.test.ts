import { beforeEach, expect, test } from "bun:test";
import { EEventType, EResearchState, eventsTable, researchRunsTable } from "@bellaclaw/database";
import { gatewayAccountResearchCancelPath } from "@bellaclaw/shared";
import { asc, eq } from "drizzle-orm";
import { DatabaseConnector } from "../database";
import { EventBus } from "../events";
import { IdentityService } from "../identity";
import { ResearchService } from "../research";
import { EResearchErrorCode } from "../research/types";
import { setupInternalApi } from ".";
import { internalRequest, resetServices } from "./test-utils";

resetServices([EventBus, IdentityService, ResearchService]);

beforeEach(async () => {
  setupInternalApi();
  ResearchService.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
});

async function cancel(accountId: string): Promise<[number, unknown]> {
  const response = await internalRequest("POST", gatewayAccountResearchCancelPath(accountId));
  const answer: [number, unknown] = [response.status, await response.json()];
  await EventBus.instance.idle();
  return answer;
}

test("the app's cancel ends the Bella conversation's running research on its lane, with a notice in the chat; with nothing running it answers 409", async () => {
  const accountId = `acct-${crypto.randomUUID()}`;
  const conversationKey = `bella:${accountId}`;
  const runId = crypto.randomUUID();
  const db = DatabaseConnector.instance.database;
  await db.insert(researchRunsTable).values({
    id: runId,
    ownerKey: `account:${accountId}`,
    conversationKey,
    topic: "heat pumps",
    task: "Compare brands.",
    state: EResearchState.Running,
    steps: [],
    createdAt: new Date(),
    endedAt: null,
  });

  expect(await cancel(accountId)).toEqual([200, { runId }]);
  const [run] = await db.select().from(researchRunsTable).where(eq(researchRunsTable.id, runId));
  expect(run?.state).toBe(EResearchState.Cancelled);
  const events = await db
    .select({ type: eventsTable.type, key: eventsTable.key, payload: eventsTable.payload })
    .from(eventsTable)
    .where(eq(eventsTable.key, conversationKey))
    .orderBy(asc(eventsTable.seq));
  expect(events).toEqual([
    {
      type: EEventType.ResearchCancelRequested,
      key: conversationKey,
      payload: { ownerKey: `account:${accountId}`, conversationKey, notice: true },
    },
    {
      type: EEventType.NoticeReady,
      key: conversationKey,
      payload: { chatId: conversationKey, text: "The research on heat pumps was cancelled." },
    },
    {
      type: EEventType.ResearchChanged,
      key: conversationKey,
      payload: { ownerKey: `account:${accountId}`, conversationKey, runId },
    },
  ]);

  expect(await cancel(accountId)).toEqual([
    409,
    { error: expect.any(String), code: EResearchErrorCode.NotRunning },
  ]);
});
