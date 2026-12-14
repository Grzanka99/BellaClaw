import { EEventType } from "@bellaclaw/database";
import type { TGatewayStreamEvent, TOption } from "@bellaclaw/shared";
import type { TAgentStep } from "../ai/agent-harness/types";
import { ESubscriptionMode, EventBus } from "../events";
import { IdentityService } from "../identity";
import { EIdentityLinkOwner } from "../identity/schema";
import { EMessagePlatform } from "../messaging/types";

type TAppStreamListener = (event: TGatewayStreamEvent) => void;

// NOTE: the app's live stream: nudges, typing, steps, list, contact, research, reminder and server
// update changes and confidential replies for the edge, which fans them out per account. Live
// only: a stream that was not open misses nothing it can get back, because the app compares
// revisions and reads its lists, mentions, research, reminders and server on every connect, and a
// confidential reply is never stored. Only account conversations reach it
export class AppStream {
  private static _instance: TOption<AppStream>;
  // the open streams of the edge
  private listeners = new Set<TAppStreamListener>();

  private constructor() {}

  public static get instance() {
    if (!AppStream._instance) {
      AppStream._instance = new AppStream();
    }

    return AppStream._instance;
  }

  // NOTE: the conversation and turn handlers send without awaiting, so on one conversation's lane
  // the stream follows log order: typing on (requested), typing on (started), the user's row,
  // typing off, the reply
  public setup(): void {
    const bus = EventBus.instance;

    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ConversationChanged,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        const { conversationKey, ownerKey, revision, rewriteRevision } = event.payload;
        this.send(ownerKey, (accountId) => ({
          type: "changed",
          accountId,
          conversationKey,
          revision,
          rewriteRevision,
        }));
      },
    });

    // a deleted plain chat: open clients drop it; one that was not open finds it gone from the list
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ConversationDeleted,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        const { conversationKey, ownerKey } = event.payload;
        this.send(ownerKey, (accountId) => ({ type: "deleted", accountId, conversationKey }));
      },
    });

    // the account's lists changed, by the app or the model: open clients read them again
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ListsChanged,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        this.send(event.payload.ownerKey, (accountId) => ({ type: "lists", accountId }));
      },
    });

    // a research run of the conversation changed: open clients read it again
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ResearchChanged,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        const { conversationKey, ownerKey } = event.payload;
        this.send(ownerKey, (accountId) => ({ type: "research", accountId, conversationKey }));
      },
    });

    // the account's due nagging reminders changed: one fired, was snoozed, stopped, or was replaced
    // by an update with a new id. Open clients read them again
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.CronFired,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        if (event.payload.nagEveryMinutes === undefined) {
          return;
        }

        this.send(event.payload.scope, (accountId) => ({ type: "reminders", accountId }));
      },
    });

    const reminderJobEvents: (
      | EEventType.CronJobScheduled
      | EEventType.CronJobCancelled
      | EEventType.CronJobSnoozed
    )[] = [EEventType.CronJobScheduled, EEventType.CronJobCancelled, EEventType.CronJobSnoozed];

    for (const type of reminderJobEvents) {
      bus.subscribe({
        consumer: "app-stream",
        type,
        mode: ESubscriptionMode.Live,
        backoffMs: [],
        handler: async (event) => {
          const { job } = event.payload;

          if (job.nagEveryMinutes === undefined || job.firstFiredAt === undefined) {
            return;
          }

          this.send(job.scope, (accountId) => ({ type: "reminders", accountId }));
        },
      });
    }

    // the server's update changed, for every account: open clients read it again, and the server
    // answers only an account that may see it
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ServerUpdateChanged,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async () => {
        for (const listener of this.listeners) {
          listener({ type: "server" });
        }
      },
    });

    // the account's contacts changed: open clients read its mentions again
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ContactsChanged,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        this.send(event.payload.ownerKey, (accountId) => ({ type: "contacts", accountId }));
      },
    });

    // a linked address's contacts moved to the account, with no contacts.changed: the same read
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.IdentityLinkMoved,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        if (event.payload.owner !== EIdentityLinkOwner.Contacts) {
          return;
        }

        this.send(event.payload.ownerKey, (accountId) => ({ type: "contacts", accountId }));
      },
    });

    // a confidential reply to a message sent from the app is shown once and its text never stored;
    // one ready while no app stream is open is lost. A command's carries its run and the request's
    // clientMessageId
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.ReplyReady,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        const { conversationKey, ownerKey, channel, text, confidential, display } = event.payload;

        if (confidential !== true || channel !== EMessagePlatform.App) {
          return;
        }

        this.send(ownerKey, (accountId) => ({
          type: "reply",
          accountId,
          conversationKey,
          text,
          command: display?.command,
          clientMessageId: display?.request?.clientMessageId,
        }));
      },
    });

    const turnTypingEvents: [
      (
        | EEventType.TurnRequested
        | EEventType.TurnStarted
        | EEventType.TurnCompleted
        | EEventType.TurnFailed
      ),
      boolean,
    ][] = [
      [EEventType.TurnRequested, true],
      [EEventType.TurnStarted, true],
      [EEventType.TurnCompleted, false],
      [EEventType.TurnFailed, false],
    ];

    // a turn runs in the account's conversation whatever channel its message came from. Typing
    // also turns on when the turn starts: a turn queued behind another runs after that one's
    // typing off, and a turn forwarded during a link was requested under the address's owner
    for (const [type, typing] of turnTypingEvents) {
      bus.subscribe({
        consumer: "app-stream",
        type,
        mode: ESubscriptionMode.Live,
        backoffMs: [],
        handler: async (event) => {
          this.typing(event.payload.ownerKey, event.payload.conversationKey, typing);
        },
      });
    }

    // a dead turn request must not leave typing on; its dead letter names only its chat. Other
    // dead letters say nothing about typing: a later turn of the chat may be running
    bus.subscribe({
      consumer: "app-stream",
      type: EEventType.EventDeadLettered,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        if (
          event.payload.eventType !== EEventType.TurnRequested ||
          event.trace.chatId === undefined
        ) {
          return;
        }

        const resolved = await IdentityService.instance.resolve(event.trace.chatId);

        if (resolved !== undefined) {
          this.typing(resolved.ownerKey, resolved.conversationKey, false);
        }
      },
    });
  }

  // listener: called for every event while the stream is open. Returns what closes it
  public listen(listener: TAppStreamListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  // a tool call of a conversation's reply turn, sent by the turn as it runs: no event carries it,
  // and the reply row stores the turn's steps
  public step(ownerKey: string, conversationKey: string, step: TAgentStep): void {
    this.send(ownerKey, (accountId) => ({ type: "step", accountId, conversationKey, ...step }));
  }

  private typing(ownerKey: string, conversationKey: string, typing: boolean): void {
    this.send(ownerKey, (accountId) => ({ type: "typing", accountId, conversationKey, typing }));
  }

  // sends to the listeners only for an account's owner key
  private send(ownerKey: string, createEvent: (accountId: string) => TGatewayStreamEvent): void {
    const accountId = IdentityService.instance.accountIdOf(ownerKey);

    if (accountId === undefined) {
      return;
    }

    const event = createEvent(accountId);

    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
