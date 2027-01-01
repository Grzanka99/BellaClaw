import type { TBehaviorTraceContext } from "@bellaclaw/behavior-logs";
import {
  EConversationKind,
  ECronFinishedReason,
  EEventType,
  IMAGE_MARKER,
  type THistoryStep,
  type TSelectMemory,
} from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { CONVERSATION_NOT_FOUND, createLogger } from "@bellaclaw/shared";
import { getSupportedThinkingLevels, type Message } from "@earendil-works/pi-ai";
import { AgentHarness } from "../ai/agent-harness";
import { TurnSteering } from "../ai/agent-harness/steering";
import type { TAgentBlock, TMainAgentRunResult } from "../ai/agent-harness/types";
import { LlmClient, type TLlmModelConfig } from "../ai/llm";
import {
  checkAiModelChoice,
  describeAiProviderError,
  EAiModelChoiceProblem,
} from "../ai/providers/registry";
import { EModelPurpose, ERole, SAiProvider } from "../ai/types";
import { logHandlerStarted, startHandlerSpan, startMemorySaveSpan } from "../app-logger/operations";
import { startSpan } from "../app-logger/span";
import { AppStream } from "../app-stream";
import { ConversationStore } from "../conversation";
import type { TConversation, TSteeredRow } from "../conversation/types";
import type { TDatabaseHandle } from "../database";
import {
  ESubscriptionMode,
  EventBus,
  type TDerivedEmit,
  type TEventContext,
  type TEventRequester,
} from "../events";
import {
  ERejectionCode,
  type TEvent,
  type TMessageOrigin,
  type TModelChoice,
} from "../events/catalog";
import { IdentityService } from "../identity";
import { EIdentityLinkOwner } from "../identity/schema";
import { MessagingAdapter } from "../messaging";
import type { EMessagePlatform, TAttachmentRef } from "../messaging/types";
import { SettingsService } from "../settings";
import { EConfigKey, type TConfigRecord } from "../settings/schema";
import { setupTitles } from "./title";

const FAILED_REPLY = "Something went wrong.";
const INTERRUPTED_REPLY =
  "I was restarted while answering, so that reply is lost. Some actions may already be done. Check before asking again.";
const INTERRUPTED_NOTICE =
  "System notice, not from the user: the previous turn was interrupted by a restart. Its tool calls may be partly applied. The next assistant message says so.";
// what the model reads in place of the reply a stopped turn never wrote
const STOPPED_NOTE = "The user stopped this turn before it finished.";
// what the model reads in place of the last message of a turn that failed
const FAILED_NOTE =
  "This turn failed before it finished, and the user got an error message instead of a reply.";
// the lane prefix of an address's turns held while its account is being linked
const LINK_HOLD_PREFIX = "link-hold|";
// one auth check per OAuth provider, each up to 30 s, then the provider switch
const DIAGNOSE_TIMEOUT_MS = 120_000;

// a running turn that takes the messages sent meanwhile from its channel and reply address.
// seq: its own request's; offered: the requests offered to it, by request id
type TSteerableTurn = {
  steering: TurnSteering;
  seq: number;
  channel: EMessagePlatform;
  replyAddress: string;
  settings: TConfigRecord;
  offered: Map<string, TEvent<EEventType.TurnRequested>["payload"]>;
};

export class MessageHandler {
  private static _instance: TOption<MessageHandler>;
  private logger = createLogger("MESSAGE_HANDLER");
  private ai = AgentHarness.instance;
  private llm = LlmClient.instance;
  private conversations = ConversationStore.instance;
  // the abort controller of each conversation's running model turn; a lane runs one at a time
  private running = new Map<string, AbortController>();
  // the running turn of each conversation, from before its compaction to its end
  private steerable = new Map<string, TSteerableTurn>();
  // the requests a turn took in and stored; their own turn does not run
  private absorbed = new Set<string>();
  // the seq of each lane's latest request that went into no running turn
  private unoffered = new Map<string, number>();

  private constructor() {}

  public static get instance() {
    if (!MessageHandler._instance) {
      MessageHandler._instance = new MessageHandler();
    }

    return MessageHandler._instance;
  }

  // NOTE: the subscriptions of the conversation consumer share its lanes, so one lane per chat
  // orders turns, their compaction, transcript appends and message deletes. Titles run on their
  // own consumer (title.ts), and steering on the live consumer conversation-steer
  public setup(): void {
    const bus = EventBus.instance;

    bus.subscribe({
      consumer: "conversation",
      type: EEventType.TurnRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: (event, ctx) => this.handleTurn(event, ctx),
    });
    // NOTE: a message sent while its chat's turn runs, from the turn's channel and reply address,
    // goes into that turn. Its own request still reaches the lane, which skips it once the turn
    // stored it. A linked address's message is seen on each lane it passes; only the copy on the
    // running turn's lane matches
    bus.subscribe({
      consumer: "conversation-steer",
      type: EEventType.TurnRequested,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        const turn = this.steerable.get(event.key);
        const { channel, replyAddress, content, attachments, receivedAt } = event.payload;

        // NOTE: a request that waits on the lane behind the running turn keeps every later one
        // waiting too, so a steered message never overtakes one that did not steer
        if (
          turn !== undefined &&
          (this.unoffered.get(event.key) ?? 0) <= turn.seq &&
          channel === turn.channel &&
          replyAddress === turn.replyAddress &&
          turn.steering.offer({
            requestId: event.id,
            text: `${createCurrentTimeContext(turn.settings, new Date(receivedAt))}\n\n${content}`,
            refs: attachments,
            timestamp: receivedAt,
          })
        ) {
          turn.offered.set(event.id, event.payload);
          return;
        }

        this.unoffered.set(event.key, Math.max(this.unoffered.get(event.key) ?? 0, event.seq));
      },
    });
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.MessageSent,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000, 30_000],
      handler: (event, ctx) => this.saveDeliveredMessage(event, ctx),
    });
    // NOTE: a finished list of an account is a card in its Bella conversation, of the app only:
    // it is sent to no channel. An address's own list has no app and gets none
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.ListFinished,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000, 30_000],
      handler: (event, ctx) => this.saveListFinished(event, ctx),
    });
    // NOTE: a nagging reminder marked done is a receipt in the chat it delivers to, of the app
    // only: it is sent to no channel and pushed to no device. An address's own reminder has no app
    // and gets none
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.CronJobCancelled,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000, 30_000],
      handler: (event, ctx) => this.saveReminderDone(event, ctx),
    });
    // NOTE: the barrier of a link. It passes the address's lane, behind the address's running or
    // queued turn, then the account's Bella conversation's lane, behind that side's running turn,
    // and only then lets the owners move, on the address's lanes
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.IdentityLinkStarted,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000],
      handler: async (event, ctx) => {
        await ctx.complete(async (_tx, emit) => {
          emit(
            EEventType.IdentityLinkSettled,
            { ...event.payload, owner: EIdentityLinkOwner.Conversation },
            undefined,
            event.payload.conversationKey,
          );
        });
      },
    });
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.IdentityLinkSettled,
      mode: ESubscriptionMode.Durable,
      backoffMs: [1_000, 5_000],
      handler: async (event, ctx) => {
        const { owner, ...keys } = event.payload;

        if (owner !== EIdentityLinkOwner.Conversation) {
          return;
        }

        await ctx.complete(async (_tx, emit) => {
          emit(EEventType.IdentityLinkQuiet, keys, undefined, keys.chatKey);
        });
      },
    });
    // NOTE: Conversation's move follows Memory's, on the Bella conversation's lane, so a message of
    // the address forwarded there is stored before or after the move, never across it. A failed
    // fusion fails the handler, so the move waits for its retry. The retries span hours, as a
    // dead move would leave the link migrating
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.IdentityLinkMoved,
      mode: ESubscriptionMode.Durable,
      backoffMs: [
        1_000, 5_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000, 3_600_000, 3_600_000,
      ],
      handler: async (event, ctx) => {
        if (event.payload.owner === EIdentityLinkOwner.Memory) {
          await this.moveToBella(event, ctx);
        }
      },
    });
    // NOTE: on the requester's lane; the new chat has no turn yet
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.ConversationCreateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { ownerKey } = event.payload;
        const newKey = IdentityService.instance.plainConversationKey(ownerKey);

        await ctx.complete(async (tx, emit) => {
          const { conversationKey, createdAt } = await this.conversations.createPlain(
            tx,
            newKey,
            ownerKey,
            Date.now(),
          );
          emit(
            EEventType.ConversationCreated,
            { conversationKey, ownerKey, kind: EConversationKind.Plain, createdAt },
            undefined,
            undefined,
          );
        });
      },
    });
    // NOTE: agents run on a consumer of their own, so a chat turn may wait on a create without
    // waiting on its own consumer. Without a model, the owner's Main model, with Main's effort for
    // it, else Medium when the model lists it, else its first, as the app picks a plain chat's
    bus.subscribe({
      consumer: "conversation-agent",
      type: EEventType.AgentCreateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { ownerKey, name, icon, instructions, description } = event.payload;
        const conversationKey = IdentityService.instance.agentConversationKey(ownerKey);
        let model: TOption<TModelChoice> = event.payload.model;

        if (model === undefined) {
          const settings = await SettingsService.instance.getAll(ownerKey);
          const main = await this.llm.resolveModel(settings, EModelPurpose.Main);
          const provider = SAiProvider.safeParse(main.model.provider);

          if (!provider.success) {
            throw new Error(`Unknown AI provider: ${main.model.provider}`);
          }

          const levels = getSupportedThinkingLevels(main.model);
          let effort = main.effort ?? levels[0] ?? "off";

          if (main.effort === undefined && levels.includes("medium")) {
            effort = "medium";
          }

          model = { provider: provider.data, model: main.model.id, effort };
        }

        const createdAt = Date.now();
        const agent = { name, icon, instructions, description, model };

        await ctx.complete(async (tx, emit) => {
          await this.conversations.createAgent(tx, conversationKey, ownerKey, agent, createdAt);
          // an open app reads the list again
          await this.changed(tx, emit, conversationKey, ownerKey, false, undefined, undefined);
          emit(
            EEventType.ConversationCreated,
            { conversationKey, ownerKey, kind: EConversationKind.Agent, createdAt },
            undefined,
            undefined,
          );
        });
      },
    });
    bus.subscribe({
      consumer: "conversation-agent",
      type: EEventType.AgentUpdateRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { conversationKey, ownerKey, name, icon, instructions, description, model } =
          event.payload;

        await ctx.complete(async (tx, emit) => {
          const changes = { name, icon, instructions, description, model };

          if (!(await this.conversations.updateAgent(tx, conversationKey, ownerKey, changes))) {
            emit(
              EEventType.CommandRejected,
              {
                commandType: event.type,
                code: ERejectionCode.Invalid,
                message: "No such agent",
                errorCode: CONVERSATION_NOT_FOUND,
              },
              undefined,
              undefined,
            );
            return;
          }

          // the list carries the agent's settings, so an open app reads it again
          await this.changed(tx, emit, conversationKey, ownerKey, false, undefined, undefined);
          emit(EEventType.AgentUpdated, { conversationKey, ownerKey }, undefined, undefined);
        });
      },
    });
    // NOTE: on the chat's lane, behind its queued turns; a turn or a reply that reaches the lane
    // after the delete finds the chat unlisted and stores nothing
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.ConversationDeleteRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { conversationKey, ownerKey } = event.payload;

        await ctx.complete(async (tx, emit) => {
          if (!(await this.conversations.deletePlain(tx, conversationKey, ownerKey))) {
            emit(
              EEventType.CommandRejected,
              {
                commandType: event.type,
                code: ERejectionCode.Invalid,
                message: "No such plain chat",
                errorCode: CONVERSATION_NOT_FOUND,
              },
              undefined,
              undefined,
            );
            return;
          }

          emit(EEventType.ConversationDeleted, { conversationKey, ownerKey }, undefined, undefined);
        });
      },
    });
    bus.subscribe({
      consumer: "conversation",
      type: EEventType.ConversationMessageDeleteRequested,
      mode: ESubscriptionMode.Durable,
      backoffMs: [],
      handler: async (event, ctx) => {
        const { chatId, messageId } = event.payload;
        const ownerKey = await IdentityService.instance.ownerKeyOf(chatId);

        const attachments = await ctx.complete(async (tx, emit) => {
          const deleted = await this.conversations.deleteMessage(tx, chatId, messageId);

          if (deleted === undefined) {
            emit(
              EEventType.CommandRejected,
              {
                commandType: event.type,
                code: ERejectionCode.Invalid,
                message: "No such user or assistant message in this chat",
              },
              undefined,
              undefined,
            );
            return [];
          }

          emit(
            EEventType.ConversationMessageDeleted,
            { chatId, messageIds: deleted.messageIds },
            undefined,
            undefined,
          );
          await this.changed(tx, emit, chatId, ownerKey, true, undefined, undefined);
          return deleted.attachments;
        });

        // the deleted rows were the only references to these files
        for (const ref of attachments) {
          try {
            await MessagingAdapter.instance.deleteAttachment(ref);
          } catch (error) {
            this.logger.warning(`Attachment delete failed: ${String(error)}`);
          }
        }
      },
    });
    setupTitles(this.llm, this.conversations, (tx, emit, conversationKey, ownerKey) =>
      this.changed(tx, emit, conversationKey, ownerKey, false, undefined, undefined),
    );
  }

  // stops the model turn running in the conversation; false when none is running
  public stop(conversationKey: string): boolean {
    const controller = this.running.get(conversationKey);

    if (controller === undefined) {
      return false;
    }

    controller.abort();
    return true;
  }

  // NOTE: the two summaries are fused into one before the rows mix, when both chats have a
  // summary or a row of either chat would otherwise be skipped or replayed. The fusion is a model
  // call, so its result is saved as a checkpoint fact before it is applied, and a redelivery
  // applies that instead of calling the model again
  // NOTE: accepted risk: the fusion is one request to the account's main model and, when that
  // fails, one to the provider's default main model, so an input above both context windows
  // fails on every retry
  private async moveToBella(
    event: TEvent<EEventType.IdentityLinkMoved>,
    ctx: TEventContext,
  ): Promise<void> {
    const { chatKey, conversationKey, ownerKey, channel } = event.payload;
    let fused = (await ctx.findCaused(EEventType.ConversationSummariesFused, undefined))?.payload;

    if (fused === undefined) {
      const fusion = await this.conversations.loadFusion(chatKey, conversationKey);

      if (fusion.summaries > 1 || fusion.state.entries.length > 0) {
        const settings = await SettingsService.instance.getAll(ownerKey);
        const result = await this.ai.compactConversation(
          fusion.state,
          settings,
          conversationKey,
          ownerKey,
          channel,
          event.trace,
          ctx,
          true,
          undefined,
          undefined,
        );

        if (result === undefined) {
          throw new Error("The fusion of the two summaries returned no summary");
        }

        const summary = {
          chatKey,
          conversationKey,
          summary: result.state.summary,
          summarizedThroughId: fusion.state.summarizedThroughId,
          summaryTimestamp: result.state.summaryTimestamp,
        };
        await ctx.transact(async (_tx, emit) => {
          emit(EEventType.ConversationSummariesFused, summary, undefined, undefined);
        });
        fused = summary;
      }
    }

    await ctx.complete(async (tx, emit) => {
      const moved = await this.conversations.moveToBella(
        tx,
        chatKey,
        conversationKey,
        ownerKey,
        fused,
      );

      if (moved) {
        await this.changed(tx, emit, conversationKey, ownerKey, true, undefined, undefined);
      }
      emit(
        EEventType.IdentityLinkMoved,
        { ...event.payload, owner: EIdentityLinkOwner.Conversation },
        undefined,
        chatKey,
      );
    });
  }

  private async saveDeliveredMessage(
    event: TEvent<EEventType.MessageSent>,
    ctx: TEventContext,
  ): Promise<void> {
    const { transcript, display } = event.payload;

    if (transcript === undefined && display === undefined) {
      return;
    }

    // NOTE: a message for an address that is linked or being linked belongs to the account's Bella
    // conversation. It is stored on that conversation's lane, which also moves the address's rows:
    // under the address while its rows wait there to be moved, in the conversation after
    const account = await IdentityService.instance.linkedAccount(event.payload.chatId);
    let lane = event.payload.chatId;
    let chatId = lane;

    if (account !== undefined) {
      lane = account.conversationKey;
      chatId = account.conversationKey;

      if (event.key === lane && (await this.conversations.holds(event.payload.chatId))) {
        chatId = event.payload.chatId;
      }
    }

    // written on its conversation's lane only, so the row orders with that conversation's turns;
    // the forward and the ack commit together, and the emit's dedupe key keeps a redelivery
    // from forwarding twice
    if (lane !== event.key) {
      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.MessageSent, event.payload, undefined, lane);
      });
      return;
    }

    // a deleted plain chat or agent keeps no row
    if (
      (IdentityService.instance.isPlainConversation(chatId) ||
        IdentityService.instance.isAgentConversation(chatId)) &&
      !(await this.conversations.listed(chatId))
    ) {
      this.logger.warning("A message for a deleted plain chat or agent is not stored");
      return;
    }

    // an address whose rows still wait to be moved is not linked yet, so it resolves to itself
    const ownerKey = await IdentityService.instance.ownerKeyOf(chatId);

    const span = startMemorySaveSpan(event.trace, ERole.Assistant, event.payload.chars);
    let failure: TOption<string>;
    try {
      await ctx.complete(async (tx, emit) => {
        let messageId: TOption<number>;

        if (transcript !== undefined) {
          messageId = await this.conversations.saveDeliveredMessage(
            tx,
            chatId,
            event.payload.channel,
            transcript.text,
            transcript.modelText,
            transcript.notice,
            event.payload.sentAt,
            transcript.researchRunId,
          );
        }

        if (display !== undefined) {
          messageId = await this.conversations.saveDisplayMessage(
            tx,
            chatId,
            event.payload.channel,
            display,
            event.payload.sentAt,
          );
        }

        await this.changed(tx, emit, chatId, ownerKey, false, undefined, messageId);
      });
    } catch (error) {
      failure = String(error);
      throw error;
    } finally {
      span.end(failure === undefined, {}, failure);
    }
  }

  private async saveListFinished(
    event: TEvent<EEventType.ListFinished>,
    ctx: TEventContext,
  ): Promise<void> {
    const { ownerKey, name, total, finishedAt } = event.payload;

    if (IdentityService.instance.accountIdOf(ownerKey) === undefined) {
      return;
    }

    const conversationKey = await IdentityService.instance.conversationKeyOf(ownerKey);

    // written on the conversation's lane only, so the row orders with its turns
    if (conversationKey !== event.key) {
      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.ListFinished, event.payload, undefined, conversationKey);
      });
      return;
    }

    await ctx.complete(async (tx, emit) => {
      const messageId = await this.conversations.saveListFinished(
        tx,
        conversationKey,
        name,
        total,
        finishedAt,
      );
      await this.changed(tx, emit, conversationKey, ownerKey, false, undefined, messageId);
    });
  }

  private async saveReminderDone(
    event: TEvent<EEventType.CronJobCancelled>,
    ctx: TEventContext,
  ): Promise<void> {
    const { scope, title, finishedReason, finishedAt, targetConversationKey } = event.payload.job;

    if (
      finishedReason !== ECronFinishedReason.Done ||
      title === undefined ||
      finishedAt === undefined ||
      IdentityService.instance.accountIdOf(scope) === undefined
    ) {
      return;
    }

    // the chat the reminder delivers to: its agent's while that agent is listed, else the owner's
    let conversationKey = await IdentityService.instance.conversationKeyOf(scope);

    if (
      targetConversationKey !== undefined &&
      (await this.conversations.findAgent(targetConversationKey)) !== undefined
    ) {
      conversationKey = targetConversationKey;
    }

    // written on the conversation's lane only, so the row orders with its turns
    if (conversationKey !== event.key) {
      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.CronJobCancelled, event.payload, undefined, conversationKey);
      });
      return;
    }

    await ctx.complete(async (tx, emit) => {
      await this.conversations.saveReminderDone(tx, conversationKey, title, finishedAt);
      await this.changed(tx, emit, conversationKey, scope, false, undefined, undefined);
    });
  }

  private async handleTurn(
    event: TEvent<EEventType.TurnRequested>,
    ctx: TEventContext,
  ): Promise<void> {
    if (this.absorbed.delete(event.id)) {
      this.logger.info("handleTurn: an earlier turn took this message in, it does not run again");
      return;
    }

    const {
      content,
      attachments,
      receivedAt,
      clientMessageId,
      model: chosenModel,
      ...requested
    } = event.payload;
    let model: TOption<TModelChoice> = chosenModel;
    let origin: TMessageOrigin = requested;
    const trace = event.trace;
    const handleMessageStart = performance.now();
    this.logger.info("handleTurn: start");
    logHandlerStarted(trace, "message-handler");
    const span = startHandlerSpan(trace, "message-handler");

    // NOTE: a turn of an address that is linked or being linked waits on a hold lane of its own
    // until no link of the address's account is being made, then runs on the account's lane, in
    // the account's Bella conversation, with the account's keys. The address's and the account's
    // lanes stay free for the link's barrier and moves; the bound counts from the hold
    const account = await IdentityService.instance.linkedAccount(requested.conversationKey);

    if (account !== undefined && event.key === account.conversationKey) {
      origin = { ...requested, ...account };
    }

    // an earlier attempt died mid-run; the model must not answer twice
    if ((await ctx.findCaused(EEventType.TurnStarted, undefined)) !== undefined) {
      this.logger.warning("handleTurn: interrupted turn found, not running it again");
      await ctx.complete(async (_tx, emit) => {
        emit(
          EEventType.ReplyReady,
          {
            ...origin,
            text: INTERRUPTED_REPLY,
            transcript: {
              text: INTERRUPTED_REPLY,
              modelText: INTERRUPTED_REPLY,
              notice: INTERRUPTED_NOTICE,
            },
          },
          undefined,
          undefined,
        );
        emit(EEventType.TurnFailed, { ...origin, reason: "interrupted" }, undefined, undefined);
      });
      span.fail("interrupted", INTERRUPTED_REPLY.length);
      return;
    }

    if (account !== undefined && event.key !== account.conversationKey) {
      const holdKey = `${LINK_HOLD_PREFIX}${requested.conversationKey}`;
      let lane = holdKey;

      if (event.key === holdKey) {
        try {
          await IdentityService.instance.holdWhileLinking(
            requested.conversationKey,
            event.occurredAt,
          );
        } catch (error) {
          span.fail("link hold expired", 0);
          throw error;
        }

        lane = account.conversationKey;
      }

      await ctx.complete(async (_tx, emit) => {
        emit(EEventType.TurnRequested, event.payload, undefined, lane);
      });
      span.ok("forwarded", 0);
      return;
    }

    const { conversationKey, ownerKey, channel, kind } = origin;

    let agent: TOption<TAgentBlock>;

    // NOTE: an agent's turn runs on the agent's stored model, checked as a plain chat's choice
    if (kind === EConversationKind.Agent) {
      const stored = await this.conversations.findAgent(conversationKey);

      if (stored !== undefined) {
        agent = { name: stored.name, instructions: stored.instructions };
        model = stored.model;
      }
    }

    // a turn that reaches the lane after its plain chat or agent was deleted
    if (
      (kind === EConversationKind.Plain && !(await this.conversations.listed(conversationKey))) ||
      (kind === EConversationKind.Agent && agent === undefined)
    ) {
      this.logger.warning("handleTurn: the plain chat or agent is deleted, the turn does not run");
      span.fail("conversation deleted", 0);
      return;
    }

    let settings = await SettingsService.instance.getAll(ownerKey);

    // NOTE: a plain chat's turn runs on the provider its message carried, for this turn only, and
    // an agent's on its stored one. The turn may start long after the send was checked, so the
    // choice is checked again: when the catalog no longer lists the model or the model no longer
    // supports the effort, the turn stores the user's message and fails with a reply saying so,
    // without compaction or a model run on another model. Otherwise the config the check answers is
    // the one the turn runs on and the compaction summary uses, without resolving the choice again;
    // every other purpose, such as the connector specialist's, uses that provider's saved
    // preference for its purpose, else the provider's default
    let unavailable: TOption<string>;
    let chosen: TOption<TLlmModelConfig>;

    if (model !== undefined) {
      const checked = await checkAiModelChoice(model.provider, model.model, model.effort);

      if (checked === EAiModelChoiceProblem.ModelUnavailable) {
        unavailable = `The model ${model.model} is no longer available from ${model.provider}. Choose another model and send again.`;
      } else if (checked === EAiModelChoiceProblem.EffortUnsupported) {
        unavailable = `The model ${model.model} no longer supports the effort ${model.effort}. Choose another effort and send again.`;
      } else {
        chosen = checked;
      }

      settings = { ...settings, [EConfigKey.AiProvider]: model.provider };
    }

    let persisted: TOption<TConversation>;
    const turn: TSteerableTurn = {
      steering: new TurnSteering(),
      seq: event.seq,
      channel,
      replyAddress: requested.replyAddress,
      settings,
      offered: new Map(),
    };
    this.steerable.set(conversationKey, turn);
    let conversation: TOption<TConversation>;
    let userMessageId: TOption<number>;
    // the turn's ended tool calls, stored with its reply
    const steps: THistoryStep[] = [];
    let aiRes: TOption<TMainAgentRunResult>;

    try {
      conversation = await this.conversations.load(conversationKey);
      if (conversation !== undefined && unavailable === undefined) {
        conversation = await this.compact(
          origin,
          conversation,
          settings,
          chosen,
          agent,
          trace,
          ctx,
        );
      }

      const storedText = storedTextOf(content, attachments);
      const saveSpan = startMemorySaveSpan(trace, ERole.User, storedText.length);
      let saveFailure: TOption<string>;
      let savedMessage: TSelectMemory;
      try {
        savedMessage = await ctx.transact(async (tx, emit) => {
          const row = await this.conversations.saveUserMessage(
            tx,
            conversationKey,
            channel,
            ERole.User,
            storedText,
            new Date(receivedAt),
            clientMessageId,
            attachments,
          );
          emit(EEventType.TurnStarted, { ...origin, userMessageId: row.id }, undefined, undefined);
          await this.changed(tx, emit, conversationKey, ownerKey, false, "started", undefined);
          return row;
        });
      } catch (error) {
        saveFailure = String(error);
        throw error;
      } finally {
        saveSpan.end(saveFailure === undefined, {}, saveFailure);
      }
      userMessageId = savedMessage.id;

      const chatStart = performance.now();
      const controller = new AbortController();
      const run: Parameters<AgentHarness["runMain"]>[0] = {
        prompt: content,
        conversation,
        images: {
          refs: attachments,
          fetch: (ref, maxBytes) => MessagingAdapter.instance.fetchAttachment(ref, maxBytes),
        },
        currentTimeContext: createCurrentTimeContext(settings, savedMessage.createdAt),
        conversationKey,
        ownerKey,
        settings,
        platform: channel,
        trace,
        events: ctx,
        signal: controller.signal,
        model: chosen,
        agent,
        steering: turn.steering,
        onStep: (step) => {
          AppStream.instance.step(ownerKey, conversationKey, step);

          if (step.durationMs !== undefined) {
            steps.push({
              tool: step.tool,
              label: step.label,
              detail: step.detail,
              startedAt: step.startedAt,
              durationMs: step.durationMs,
              failed: step.state === "failed",
            });
          }
        },
      };

      this.running.set(conversationKey, controller);

      try {
        if (unavailable !== undefined) {
          this.logger.warning(`handleTurn: the chosen model cannot run: ${unavailable}`);
        } else if (kind === EConversationKind.Plain) {
          aiRes = await this.ai.runPlain(run);
        } else {
          aiRes = await this.ai.runMain(run);
        }
      } finally {
        this.running.delete(conversationKey);
      }

      this.logger.info(
        `handleTurn: AI chat completed (${(performance.now() - chatStart).toFixed(0)}ms)`,
      );

      // NOTE: a stopped turn keeps what it did: its rows and steps are stored as a completed
      // turn's, so the model knows which tool calls ran, and no reply is sent, since the command
      // answered. Its last message, the aborted reply that is never replayed to the model, becomes
      // a note that it was stopped
      if (aiRes?.stopReason === "aborted") {
        const messages = endedWith(aiRes.messages, STOPPED_NOTE);
        const steeredRows = this.steeredRows(turn, aiRes.steered);
        await ctx.complete(async (tx, emit) => {
          await this.conversations.saveTurn(
            tx,
            conversationKey,
            channel,
            messages,
            savedMessage.id,
            conversation,
            steps,
            steeredRows,
          );
          emit(
            EEventType.TurnCompleted,
            { ...origin, userMessageId: savedMessage.id },
            undefined,
            undefined,
          );
          await this.changed(tx, emit, conversationKey, ownerKey, false, "completed", undefined);
        });
        for (const { requestId } of aiRes.steered) {
          this.absorbed.add(requestId);
        }
        span.ok("stopped", 0);
        return;
      }

      if (aiRes === undefined || aiRes.text === undefined) {
        this.logger.warning("handleTurn: AI returned no final response");
        let fallback = FAILED_REPLY;
        const failed = aiRes?.messages.at(-1);
        let providerProblem: TOption<string>;

        if (failed?.role === "assistant" && failed.errorMessage !== undefined) {
          providerProblem = describeAiProviderError(failed.provider, failed.errorMessage);
        }

        // NOTE: a plain chat's provider comes from its message and an agent's from its settings,
        // so the diagnosis, which switches the owner's provider, is not requested; the app learns
        // at send time that a provider cannot be used
        if (unavailable !== undefined) {
          fallback = unavailable;
        } else if (providerProblem !== undefined) {
          fallback = providerProblem;
        } else if (kind === EConversationKind.Bella) {
          const diagnosed = await ctx.request(
            EEventType.AiAuthDiagnoseRequested,
            { chatId: ownerKey, providerId: settings[EConfigKey.AiProvider] },
            {
              outcome: EEventType.AiAuthDiagnosed,
              step: undefined,
              key: undefined,
              timeoutMs: DIAGNOSE_TIMEOUT_MS,
            },
          );

          if (diagnosed.payload.problem !== undefined) {
            fallback = diagnosed.payload.problem;
          }
        }

        // NOTE: a failed run keeps what it did, as a stopped one does: its rows and steps are
        // stored, so the model knows which tool calls ran, and its last message, when the
        // assistant's, becomes a note that it failed. The messages it took in are stored with it,
        // so their requests do not run it again
        const ran = aiRes;
        let steered: TMainAgentRunResult["steered"] = [];
        if (ran !== undefined) {
          steered = ran.steered;
        }
        const steeredRows = this.steeredRows(turn, steered);
        await ctx.complete(async (tx, emit) => {
          if (ran !== undefined) {
            await this.conversations.saveTurn(
              tx,
              conversationKey,
              channel,
              endedWith(ran.messages, FAILED_NOTE),
              savedMessage.id,
              conversation,
              steps,
              steeredRows,
            );
            await this.changed(tx, emit, conversationKey, ownerKey, false, "failed", undefined);
          }
          emit(
            EEventType.ReplyReady,
            { ...origin, text: fallback, display: { text: fallback } },
            undefined,
            undefined,
          );
          emit(
            EEventType.TurnFailed,
            { ...origin, reason: "no_final_response" },
            undefined,
            undefined,
          );
        });
        for (const { requestId } of steered) {
          this.absorbed.add(requestId);
        }
        span.fail("missing final response", fallback.length);
        return;
      }

      const text = aiRes.text;
      const messages = aiRes.messages;

      const turnSpan = startMemorySaveSpan(trace, ERole.Assistant, text.length);
      let turnFailure: TOption<string>;
      const steeredRows = this.steeredRows(turn, aiRes.steered);
      try {
        persisted = await ctx.complete(async (tx, emit) => {
          const state = await this.conversations.saveTurn(
            tx,
            conversationKey,
            channel,
            messages,
            savedMessage.id,
            conversation,
            steps,
            steeredRows,
          );

          let replyId: TOption<number>;

          if (text.trim().length > 0) {
            emit(EEventType.ReplyReady, { ...origin, text }, undefined, undefined);
            // the turn's last row: its final assistant message
            replyId = state.entries.at(-1)?.id;
          }

          emit(
            EEventType.TurnCompleted,
            { ...origin, userMessageId: savedMessage.id },
            undefined,
            undefined,
          );
          await this.changed(tx, emit, conversationKey, ownerKey, false, "completed", replyId);
          return state;
        });
      } catch (error) {
        turnFailure = String(error);
        throw error;
      } finally {
        turnSpan.end(turnFailure === undefined, {}, turnFailure);
      }

      for (const { requestId } of aiRes.steered) {
        this.absorbed.add(requestId);
      }

      this.logger.info(
        `handleTurn: done (${(performance.now() - handleMessageStart).toFixed(0)}ms)`,
      );
      span.ok("completed", text.length);
    } catch (error) {
      this.logger.error(`handleTurn: failed: ${String(error)}`);
      const fail = (emit: TDerivedEmit) => {
        emit(
          EEventType.ReplyReady,
          { ...origin, text: FAILED_REPLY, display: { text: FAILED_REPLY } },
          "failed",
          undefined,
        );
        emit(EEventType.TurnFailed, { ...origin, reason: "error" }, undefined, undefined);
      };
      // NOTE: a run that ended before the error, such as one whose save failed, keeps what it did,
      // as a failed run does. When this save fails too, the turn fails without it
      const ran = aiRes;
      const ranUserMessageId = userMessageId;
      let saved = false;
      if (ran !== undefined && ranUserMessageId !== undefined) {
        try {
          const steeredRows = this.steeredRows(turn, ran.steered);
          await ctx.complete(async (tx, emit) => {
            await this.conversations.saveTurn(
              tx,
              conversationKey,
              channel,
              endedWith(ran.messages, FAILED_NOTE),
              ranUserMessageId,
              conversation,
              steps,
              steeredRows,
            );
            await this.changed(tx, emit, conversationKey, ownerKey, false, "failed", undefined);
            fail(emit);
          });
          saved = true;
          for (const { requestId } of ran.steered) {
            this.absorbed.add(requestId);
          }
        } catch (saveError) {
          this.logger.error(`handleTurn: the failed turn was not saved: ${String(saveError)}`);
        }
      }
      if (!saved) {
        await ctx.complete(async (_tx, emit) => {
          fail(emit);
        });
      }
      span.fail("failed", 0, String(error));
      return;
    } finally {
      this.steerable.delete(conversationKey);
    }

    if (persisted === undefined) {
      return;
    }

    // acked; the chat lane is still held, so the next turn waits for compaction.
    // compact() reports its own failures
    await this.compact(origin, persisted, settings, chosen, agent, trace, ctx);
  }

  // the rows of the messages a turn took in while it ran, by their index in its messages
  private steeredRows(
    turn: TSteerableTurn,
    steered: TMainAgentRunResult["steered"],
  ): Map<number, TSteeredRow> {
    const rows = new Map<number, TSteeredRow>();

    for (const { index, requestId } of steered) {
      const request = turn.offered.get(requestId);

      if (request === undefined) {
        throw new Error("A steered message was never offered to the turn");
      }

      rows.set(index, {
        channel: request.channel,
        text: storedTextOf(request.content, request.attachments),
        createdAt: new Date(request.receivedAt),
        clientMessageId: request.clientMessageId,
        attachments: request.attachments,
      });
    }

    return rows;
  }

  // the revision and the fact commit with the transcript change they report; rewrite: the change
  // is not an append (a delete, or rows moved in by a merge); messageId: the assistant row a
  // reply, delivery or notice appended
  private async changed(
    tx: TDatabaseHandle,
    emit: TDerivedEmit,
    conversationKey: string,
    ownerKey: string,
    rewrite: boolean,
    step: TOption<string>,
    messageId: TOption<number>,
  ): Promise<void> {
    const { revision, rewriteRevision } = await this.conversations.raiseRevision(
      tx,
      conversationKey,
      ownerKey,
      rewrite,
    );
    emit(
      EEventType.ConversationChanged,
      { conversationKey, ownerKey, revision, rewriteRevision, messageId },
      step,
      undefined,
    );
  }

  private async compact(
    origin: TMessageOrigin,
    state: TConversation,
    settings: TConfigRecord,
    model: TOption<TLlmModelConfig>,
    agent: TOption<TAgentBlock>,
    trace: TBehaviorTraceContext,
    events: TEventRequester,
  ): Promise<TConversation> {
    const span = startSpan(trace, "conversation.compaction.completed", "message-handler");
    try {
      const result = await this.ai.compactConversation(
        state,
        settings,
        origin.conversationKey,
        origin.ownerKey,
        origin.channel,
        trace,
        events,
        false,
        model,
        agent,
      );
      if (result === undefined) {
        return state;
      }
      const unused = await this.conversations.saveSummary(origin.conversationKey, result.state);
      for (const ref of unused) {
        try {
          await MessagingAdapter.instance.deleteAttachment(ref);
        } catch (error) {
          this.logger.warning(`Attachment delete failed: ${String(error)}`);
        }
      }
      span.ok({
        summary: "Conversation compacted",
        metadata: {
          tokensBefore: result.tokensBefore,
          tokensAfter: result.tokensAfter,
          ...result.usage,
        },
      });
      return result.state;
    } catch (error) {
      this.logger.error(`Conversation compaction failed: ${String(error)}`);
      span.fail(String(error), {
        event: "conversation.compaction.failed",
        summary: "Kept original conversation; retry next turn",
      });
      return state;
    }
  }
}

// a user message as its transcript row shows it: one marker per image
function storedTextOf(content: string, attachments: TAttachmentRef[]): string {
  return [content, ...attachments.map(() => IMAGE_MARKER)]
    .filter((part) => part.length > 0)
    .join(" ");
}

function createCurrentTimeContext(settings: TConfigRecord, now: Date) {
  const timezone = settings[EConfigKey.AiInstructionsTimezone];

  return [
    "Message received at:",
    `UTC: ${now.toISOString()}`,
    `Timezone: ${timezone}`,
    `Local: ${now.toLocaleString("sv-SE-u-nu-latn", {
      timeZone: timezone,
      hourCycle: "h23",
    })}`,
    `Weekday: ${now.toLocaleString("en-US-u-nu-latn", {
      timeZone: timezone,
      weekday: "long",
    })}`,
  ].join("\n");
}

// a turn's messages with its last message, when it is an assistant message that a stopped or
// failed run never ended and the model is never sent, replaced by a note on how the turn ended
function endedWith(messages: Message[], note: string): Message[] {
  const ended = [...messages];
  const last = ended.at(-1);

  if (last?.role === "assistant") {
    // the provider's error text stays out of the stored history
    const { errorMessage: _errorMessage, ...kept } = last;
    ended[ended.length - 1] = {
      ...kept,
      content: [{ type: "text", text: note }],
      stopReason: "stop",
    };
  }

  return ended;
}
