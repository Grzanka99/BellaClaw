import {
  EEventType,
  EResearchState,
  findRunningResearch,
  researchRunsTable,
  type TResearchRun,
} from "@bellaclaw/database";
import { createLogger, type TLogger, type TOption } from "@bellaclaw/shared";
import { and, eq } from "drizzle-orm";
import { AgentHarness } from "../ai/agent-harness";
import type { TAgentStep } from "../ai/agent-harness/types";
import { DatabaseConnector, type TDatabaseHandle, type TDatabaseTransaction } from "../database";
import { commandFailed, ESubscriptionMode, EventBus, type TEventContext } from "../events";
import { ERejectionCode, type TEvent } from "../events/catalog";
import { IdentityService } from "../identity";
import { SettingsService } from "../settings";
import { EConfigKey } from "../settings/schema";
import { EResearchErrorCode } from "./types";

export type TRunningResearch = Pick<TResearchRun, "topic" | "createdAt" | "steps">;

// Background research runs of a chat, one running per conversation. A run executes on a lane of
// its own, so the chat stays free, and posts its answer to the chat as a delivery
export class ResearchService {
  private static _instance: TOption<ResearchService>;
  private logger: TLogger = createLogger("RESEARCH");
  private ai = AgentHarness.instance;
  // the abort controllers of the runs in this process, by run id
  private controllers = new Map<string, AbortController>();

  private constructor() {}

  public static get instance() {
    if (!ResearchService._instance) {
      ResearchService._instance = new ResearchService();
    }

    return ResearchService._instance;
  }

  public setup(): void {
    EventBus.instance.subscribe({
      consumer: "research",
      type: EEventType.ResearchStartRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) => this.handleStart(event, ctx),
    });
    // NOTE: a run that dies mid-way, or whose result fails to commit, is marked interrupted on
    // redelivery, never rerun, so no run stays running
    EventBus.instance.subscribe({
      consumer: "research",
      type: EEventType.ResearchStarted,
      mode: ESubscriptionMode.Durable,
      backoffMs: [5_000],
      handler: (event, ctx) => this.handleRun(event, ctx),
    });
    EventBus.instance.subscribe({
      consumer: "research",
      type: EEventType.ResearchCancelRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) => this.handleCancel(event, ctx),
    });
    EventBus.instance.subscribe({
      consumer: "research",
      type: EEventType.ConversationDeleted,
      mode: ESubscriptionMode.Durable,
      backoffMs: [5_000],
      handler: (event, ctx) => this.handleConversationDeleted(event, ctx),
    });
  }

  // the conversation's running research run, for the chat agent's prompt
  public async running(conversationKey: string): Promise<TOption<TRunningResearch>> {
    const run = await DatabaseConnector.instance.run((db) =>
      findRunningResearch(db, conversationKey),
    );

    if (run === undefined) {
      return undefined;
    }

    return { topic: run.topic, createdAt: run.createdAt, steps: run.steps };
  }

  private async handleStart(event: TEvent<EEventType.ResearchStartRequested>, ctx: TEventContext) {
    const { ownerKey, conversationKey, topic, task } = event.payload;

    try {
      await ctx.complete(async (tx, emit) => {
        if ((await findRunningResearch(tx, conversationKey)) !== undefined) {
          emit(
            EEventType.CommandRejected,
            {
              commandType: event.type,
              code: ERejectionCode.Invalid,
              message: "A research run is already running in this chat.",
              errorCode: EResearchErrorCode.Running,
            },
            undefined,
            undefined,
          );
          return;
        }

        const runId = crypto.randomUUID();
        await tx.insert(researchRunsTable).values({
          id: runId,
          ownerKey,
          conversationKey,
          topic,
          task,
          state: EResearchState.Running,
          steps: [],
          createdAt: new Date(),
          endedAt: null,
        });
        // NOTE: the run gets a lane of its own, so it never holds the chat's lane
        emit(
          EEventType.ResearchStarted,
          { runId, ownerKey, conversationKey, topic, task },
          undefined,
          `research|${runId}`,
        );
        emit(
          EEventType.ResearchChanged,
          { ownerKey, conversationKey, runId },
          undefined,
          undefined,
        );
      });
    } catch (error) {
      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.CommandRejected, commandFailed(event.type, error), undefined, undefined);
      });
    }
  }

  private async handleRun(event: TEvent<EEventType.ResearchStarted>, ctx: TEventContext) {
    const { runId, ownerKey, conversationKey, topic, task } = event.payload;
    const changed = { ownerKey, conversationKey, runId };

    // an earlier delivery began the run and the process died: the agent never runs twice
    if ((await ctx.findCaused(EEventType.ResearchRunStarted, undefined)) !== undefined) {
      await ctx.complete(async (tx, emit) => {
        if (!(await this.end(tx, runId, EResearchState.Interrupted))) {
          return;
        }

        emit(
          EEventType.NoticeReady,
          {
            chatId: conversationKey,
            text: `The research on ${topic} was interrupted. Ask again to redo it.`,
          },
          undefined,
          conversationKey,
        );
        emit(EEventType.ResearchChanged, changed, undefined, conversationKey);
      });
      return;
    }

    // NOTE: registered before the row is read, so a cancel that commits after the read aborts it
    const controller = new AbortController();
    this.controllers.set(runId, controller);

    try {
      const row = await DatabaseConnector.instance.run((db) => this.find(db, runId));

      // cancelled before it started
      if (row?.state !== EResearchState.Running) {
        return;
      }

      await ctx.transact(async (_tx, emit) => {
        emit(EEventType.ResearchRunStarted, { runId }, undefined, undefined);
      });

      // NOTE: step writes run one after another, in the order the run reports them
      let stepWrites = Promise.resolve();
      const onStep = (step: TAgentStep) => {
        stepWrites = stepWrites
          .then(() => this.recordStep(ctx, changed, step))
          .catch((error) => {
            this.logger.warning(`handleRun: step of run ${runId} not saved: ${String(error)}`);
          });
      };

      let text: TOption<string>;
      let toolCallCount = 0;
      let state = EResearchState.Completed;

      try {
        const settings = await SettingsService.instance.getAll(ownerKey);
        const resolved = await IdentityService.instance.resolve(conversationKey);
        const timezone = settings[EConfigKey.AiInstructionsTimezone];
        const now = new Date();
        const result = await this.ai.runResearch({
          prompt: `Research brief.\nTopic: ${topic}\nTask: ${task}`,
          conversationKey,
          ownerKey,
          settings,
          currentTimeContext: [
            "Research started at:",
            `UTC: ${now.toISOString()}`,
            `Timezone: ${timezone}`,
            `Local: ${now.toLocaleString("sv-SE-u-nu-latn", { timeZone: timezone, hourCycle: "h23" })}`,
            `Weekday: ${now.toLocaleString("en-US-u-nu-latn", { timeZone: timezone, weekday: "long" })}`,
          ].join("\n"),
          platform: resolved?.destination.channel,
          trace: { ...event.trace, chatId: conversationKey },
          events: ctx,
          conversation: undefined,
          signal: controller.signal,
          onStep,
        });
        text = result.text?.trim();
        toolCallCount = result.toolCallCount;
        // NOTE: the context-window stop's text is a canned "too large" reply, not an answer
        if (result.stopReason === "context-window") {
          text = undefined;
        }
        // forced to answer by its tool budget, its context cap or a repeated tool batch
        if (["iteration-limit", "context-cap", "repeated-tool-calls"].includes(result.stopReason)) {
          state = EResearchState.CutShort;
        }
      } catch (error) {
        this.logger.error(`handleRun: run ${runId} failed: ${String(error)}`);
      }

      await stepWrites;

      await ctx.complete(async (tx, emit) => {
        if (text !== undefined && text.length > 0) {
          // cancelled meanwhile
          if (!(await this.end(tx, runId, state))) {
            return;
          }

          emit(
            EEventType.DeliveryReady,
            {
              chatId: conversationKey,
              text,
              transcript: {
                text,
                modelText: `[RESEARCH ${topic}]: ${text}`,
                notice: `Research notice, not from the user: the research on "${topic}" (task: ${task}) ended at ${new Date().toISOString()} as a separate agent run that made ${toolCallCount} tool calls, such as web searches. The next assistant message is its answer.`,
                researchRunId: runId,
              },
            },
            undefined,
            // the chat lane, so the transcript append orders with the chat's turns
            conversationKey,
          );
        } else {
          if (!(await this.end(tx, runId, EResearchState.Failed))) {
            return;
          }

          emit(
            EEventType.NoticeReady,
            {
              chatId: conversationKey,
              text: `The research on ${topic} failed. Ask again to retry.`,
            },
            undefined,
            conversationKey,
          );
        }

        emit(EEventType.ResearchChanged, changed, undefined, conversationKey);
      });
    } finally {
      this.controllers.delete(runId);
    }
  }

  private async handleCancel(
    event: TEvent<EEventType.ResearchCancelRequested>,
    ctx: TEventContext,
  ) {
    const { ownerKey, conversationKey, notice } = event.payload;
    let runId: TOption<string>;

    try {
      runId = await ctx.complete(async (tx, emit) => {
        const run = await findRunningResearch(tx, conversationKey);

        if (run === undefined) {
          emit(
            EEventType.CommandRejected,
            {
              commandType: event.type,
              code: ERejectionCode.Invalid,
              message: "No research run is running in this chat.",
              errorCode: EResearchErrorCode.NotRunning,
            },
            undefined,
            undefined,
          );
          return undefined;
        }

        await this.end(tx, run.id, EResearchState.Cancelled);

        if (notice) {
          emit(
            EEventType.NoticeReady,
            { chatId: conversationKey, text: `The research on ${run.topic} was cancelled.` },
            undefined,
            conversationKey,
          );
        }

        emit(
          EEventType.ResearchChanged,
          { ownerKey, conversationKey, runId: run.id },
          undefined,
          undefined,
        );
        return run.id;
      });
    } catch (error) {
      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.CommandRejected, commandFailed(event.type, error), undefined, undefined);
      });
      return;
    }

    if (runId !== undefined) {
      this.controllers.get(runId)?.abort();
    }
  }

  // the chat is gone with its history: its runs go too, and a run in flight ends without a word,
  // since its end finds no row
  private async handleConversationDeleted(
    event: TEvent<EEventType.ConversationDeleted>,
    ctx: TEventContext,
  ) {
    const deleted = await ctx.complete(async (tx) => {
      return await tx
        .delete(researchRunsTable)
        .where(eq(researchRunsTable.conversationKey, event.payload.conversationKey))
        .returning({ id: researchRunsTable.id });
    });

    for (const { id } of deleted) {
      this.controllers.get(id)?.abort();
    }
  }

  // ends the run in state when it is still running; false when it ended already
  private async end(tx: TDatabaseTransaction, runId: string, state: EResearchState) {
    const ended = await tx
      .update(researchRunsTable)
      .set({ state, endedAt: new Date() })
      .where(
        and(eq(researchRunsTable.id, runId), eq(researchRunsTable.state, EResearchState.Running)),
      )
      .returning({ id: researchRunsTable.id });

    return ended.length > 0;
  }

  private async find(db: TDatabaseHandle, runId: string): Promise<TOption<TResearchRun>> {
    const rows = await db.select().from(researchRunsTable).where(eq(researchRunsTable.id, runId));

    return rows[0];
  }

  // a started step is added; an ended one replaces its started entry
  private async recordStep(
    ctx: TEventContext,
    changed: { ownerKey: string; conversationKey: string; runId: string },
    step: TAgentStep,
  ) {
    await ctx.transact(async (tx, emit) => {
      const row = await this.find(tx, changed.runId);

      if (row?.state !== EResearchState.Running) {
        return;
      }

      const steps = [...row.steps];
      const index = steps.findIndex((stored) => stored.stepId === step.stepId);

      if (index === -1) {
        steps.push(step);
      } else {
        steps[index] = step;
      }

      await tx
        .update(researchRunsTable)
        .set({ steps })
        .where(eq(researchRunsTable.id, changed.runId));
      emit(
        EEventType.ResearchChanged,
        changed,
        `${step.stepId}:${step.state}`,
        changed.conversationKey,
      );
    });
  }
}
