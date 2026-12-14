import { EEventType, serverUpdateTable } from "@bellaclaw/database";
import { type TOption, writeUpdateRequest } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { DatabaseConnector, type TDatabaseHandle } from "../database";
import { commandFailed, ESubscriptionMode, EventBus, type TEventContext } from "../events";
import type { TEvent, TEventPayloads } from "../events/catalog";

// the one row of server_update
const ROW_ID = 1;
// a running run not stepped for this long is taken as dead, so the button can start another
const STALE_RUN_MS = 30 * 60_000;

export type TServerUpdate = TEventPayloads[EEventType.ServerUpdateChanged];

// The update the app's Update button started, for the whole server: it asks the updater as
// !update does, and keeps the run's latest step, which outlives the restart the update causes.
// Steps go to the app's Server row, never to a chat
export class ServerUpdate {
  private static _instance: TOption<ServerUpdate>;

  private constructor() {}

  public static get instance() {
    if (!ServerUpdate._instance) {
      ServerUpdate._instance = new ServerUpdate();
    }

    return ServerUpdate._instance;
  }

  public setup(): void {
    const bus = EventBus.instance;

    bus.subscribe({
      consumer: "server-update",
      type: EEventType.ServerUpdateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) => this.handleRequested(event, ctx),
    });
    bus.subscribe({
      consumer: "server-update",
      type: EEventType.ServerUpdateStepped,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000],
      handler: async (event, ctx) => {
        await ctx.complete(async (tx, emit) => {
          const current = await this.latest(tx);

          // a late step of a replaced run leaves the newer run alone
          if (current !== undefined && current.runId !== event.payload.runId) {
            return;
          }

          const update = await this.save(tx, event.payload);
          emit(EEventType.ServerUpdateChanged, update, undefined, undefined);
        });
      },
    });
  }

  // the latest button run, undefined before the first
  public async latest(db: TDatabaseHandle): Promise<TOption<TServerUpdate>> {
    const [row] = await db.select().from(serverUpdateTable).where(eq(serverUpdateTable.id, ROW_ID));

    if (row === undefined) {
      return undefined;
    }

    return {
      runId: row.runId,
      text: row.text,
      state: row.state,
      outcome: row.outcome,
      updatedAt: row.updatedAt.getTime(),
    };
  }

  // A run still running answers with itself, so a second press queues nothing, unless its last
  // step is older than STALE_RUN_MS. Without the updater's folder the run fails at once, as
  // !update does
  private async handleRequested(
    event: TEvent<EEventType.ServerUpdateRequested>,
    ctx: TEventContext,
  ): Promise<void> {
    try {
      const current = await DatabaseConnector.instance.run((db) => this.latest(db));

      if (current?.state === "running" && Date.now() - current.updatedAt < STALE_RUN_MS) {
        await ctx.complete(async (_tx, emit) => {
          emit(EEventType.ServerUpdateChanged, current, undefined, undefined);
        });
        return;
      }

      // only the container deployment shares this folder with the updater
      const directory = Bun.env.BELLACLAW_UPDATER_DIR;
      const runId = crypto.randomUUID();
      let step: Omit<TServerUpdate, "updatedAt"> = {
        runId,
        text: "Self-update is unavailable: the server is not running next to its updater.",
        state: "failed",
        outcome: "unavailable",
      };

      if (directory !== undefined) {
        await writeUpdateRequest(directory, { source: "app", runId });
        step = { runId, text: "Checking for an update.", state: "running", outcome: "checking" };
      }

      await ctx.complete(async (tx, emit) => {
        emit(EEventType.ServerUpdateChanged, await this.save(tx, step), undefined, undefined);
      });
    } catch (error) {
      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.CommandRejected, commandFailed(event.type, error), undefined, undefined);
      });
    }
  }

  private async save(
    db: TDatabaseHandle,
    step: Omit<TServerUpdate, "updatedAt">,
  ): Promise<TServerUpdate> {
    const updatedAt = new Date();
    const row = { id: ROW_ID, ...step, updatedAt };

    await db
      .insert(serverUpdateTable)
      .values(row)
      .onConflictDoUpdate({ target: serverUpdateTable.id, set: row });

    return { ...step, updatedAt: updatedAt.getTime() };
  }
}
