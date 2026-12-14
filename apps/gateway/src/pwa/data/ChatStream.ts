import type { TOption } from "@bellaclaw/shared";
import { EAuthor, ESendState, type TCommandRun } from "../model/Message";
import {
  chatIdOf,
  conversationOf,
  isAssistantChat,
  type TChatState,
  toRun,
  withEntry,
  withoutConversation,
  withoutEntry,
} from "./ChatState";
import { type ChatSync, wait } from "./ChatSync";
import { SOkBody } from "./remote/ApiBodies";
import type { ApiClient } from "./remote/ApiClient";
import { SStreamEventBody, type TStreamEventBody } from "./remote/ChatBodies";
import type { MutableState } from "./State";

const UNAUTHORIZED = 401;

// The live stream of ChatRepository's state and its events. A dropped stream reconnects after
// firstRetryMs, doubling to maxRetryMs. A `check` or `changed` has sync read the list, and sync's
// failed reads are tried again while the stream runs. A `deleted` event drops the conversation; a
// `reply` is dated by now. A `step` is kept until its conversation's typing ends or a `check`. A
// `check` or `lists` event calls onListsChanged, so the lists are read again. A `check` reads the
// command catalog and the contacts to mention, and a `contacts` event the contacts. A `check`, for
// each chat with research (BellaClaw's and each bot's), or a `research` of one, calls
// onResearchChanged with its key, so its research run is read again; a `changed` of one calls
// onResearchChatChanged. A `check` or `server` event calls onServerChanged, so the server is read
// again. A `check` or `reminders` event calls onRemindersChanged, so the reminders are read again.
// Each `check` and `ping` is acked
// (`POST /api/stream/ack`): only a stream the page acks holds the server's pushes back
export class ChatStream {
  readonly #api: ApiClient;
  readonly #state: MutableState<TChatState>;
  readonly #sync: ChatSync;
  readonly #forget: (conversationKey: string) => void;
  readonly #firstRetryMs: number;
  readonly #maxRetryMs: number;
  readonly #onListsChanged: () => void;
  readonly #onResearchChanged: (conversationKey: string) => void;
  readonly #onResearchChatChanged: (conversationKey: string) => void;
  readonly #onServerChanged: () => void;
  readonly #onRemindersChanged: () => void;

  constructor(options: {
    api: ApiClient;
    state: MutableState<TChatState>;
    sync: ChatSync;
    forget: (conversationKey: string) => void;
    firstRetryMs: number;
    maxRetryMs: number;
    onListsChanged: () => void;
    onResearchChanged: (conversationKey: string) => void;
    onResearchChatChanged: (conversationKey: string) => void;
    onServerChanged: () => void;
    onRemindersChanged: () => void;
  }) {
    this.#api = options.api;
    this.#state = options.state;
    this.#sync = options.sync;
    this.#forget = options.forget;
    this.#firstRetryMs = options.firstRetryMs;
    this.#maxRetryMs = options.maxRetryMs;
    this.#onListsChanged = options.onListsChanged;
    this.#onResearchChanged = options.onResearchChanged;
    this.#onResearchChatChanged = options.onResearchChatChanged;
    this.#onServerChanged = options.onServerChanged;
    this.#onRemindersChanged = options.onRemindersChanged;
  }

  // Keeps the stream open, reconnecting after a drop with a growing delay, until signal aborts
  // (the page hidden, a session change) or the session ends. Failed reads are tried again
  // meanwhile, so they end with it
  async run(signal: AbortSignal) {
    this.#sync.live = signal;

    try {
      let delay = this.#firstRetryMs;

      while (!signal.aborted) {
        let opened = false;
        const result = await this.#api.streamSignedIn("/api/stream", signal, (type, data) => {
          opened = true;
          let json: unknown;

          try {
            json = JSON.parse(data);
          } catch {
            // an event this app cannot read is skipped
            return;
          }

          const event = SStreamEventBody.safeParse(json);

          if (event.success) {
            this.#onEvent(type, event.data);
          }
        });
        // typing and steps stay until the next stream's check, which replays the turns still running
        this.#state.update((current) => ({ ...current, isStreamOpen: false }));

        if (result.kind === "apiError" && result.status === UNAUTHORIZED) {
          return;
        }

        if (opened) {
          delay = this.#firstRetryMs;
        }

        await wait(delay, signal);
        delay = Math.min(delay * 2, this.#maxRetryMs);
      }
    } finally {
      if (this.#sync.live === signal) {
        this.#sync.live = undefined;
      }
    }
  }

  #onEvent(type: string, event: TStreamEventBody) {
    const key = event.conversationKey;

    if (type === "check") {
      void this.#ack();
      this.#state.update((current) => ({
        ...current,
        isStreamOpen: true,
        typing: new Set(),
        steps: new Map(),
      }));
      void this.#sync.refreshList();
      void this.#sync.refreshCommands();
      void this.#sync.refreshMentions();
      this.#onListsChanged();
      const current = this.#state.value;

      for (const conversation of current.conversations) {
        if (isAssistantChat(current, conversation.conversationKey)) {
          this.#onResearchChanged(conversation.conversationKey);
        }
      }

      this.#onServerChanged();
      this.#onRemindersChanged();
    } else if (type === "ping") {
      void this.#ack();
    } else if (type === "lists") {
      this.#onListsChanged();
    } else if (type === "research") {
      if (key !== undefined && isAssistantChat(this.#state.value, key)) {
        this.#onResearchChanged(key);
      }
    } else if (type === "server") {
      this.#onServerChanged();
    } else if (type === "reminders") {
      this.#onRemindersChanged();
    } else if (type === "contacts") {
      void this.#sync.refreshMentions();
    } else if (type === "changed") {
      void this.#sync.refreshList();

      if (key !== undefined && isAssistantChat(this.#state.value, key)) {
        this.#onResearchChatChanged(key);
      }
    } else if (type === "typing" && key !== undefined) {
      this.#state.update((current) => {
        const typing = new Set(current.typing);

        if (event.typing) {
          typing.add(key);
          return { ...current, typing };
        }

        typing.delete(key);

        return { ...current, typing, steps: withoutEntry(current.steps, key) };
      });
    } else if (type === "step" && key !== undefined) {
      const { stepId, tool, label, startedAt } = event;

      if (
        stepId === undefined ||
        tool === undefined ||
        label === undefined ||
        startedAt === undefined
      ) {
        return;
      }

      let durationMs: TOption<number>;

      if (event.state !== "started") {
        durationMs = event.durationMs ?? 0;
      }

      const step = {
        tool,
        label,
        detail: event.detail ?? "",
        startedAt,
        durationMs,
        failed: event.state === "failed",
      };
      this.#state.update((current) => ({
        ...current,
        steps: withEntry(
          current.steps,
          key,
          withEntry(current.steps.get(key) ?? new Map(), stepId, step),
        ),
      }));
    } else if (type === "deleted" && key !== undefined) {
      this.#state.update((current) => withoutConversation(current, key));
      this.#forget(key);
    } else if (type === "reply" && key !== undefined && event.text !== undefined) {
      const text = event.text;
      let command: TOption<TCommandRun>;

      if (event.command !== undefined) {
        command = toRun(event.command);
      }

      this.#state.update((current) => {
        const conversation = conversationOf(current, key);
        let chatId = key;

        if (conversation !== undefined) {
          chatId = chatIdOf(conversation);
        }

        const reply = {
          id: `reply-${crypto.randomUUID()}`,
          chatId,
          author: EAuthor.Assistant,
          text,
          sentAt: Date.now(),
          images: [],
          sendState: ESendState.Stored,
          failure: undefined,
          steps: [],
          scheduled: false,
          finishedList: undefined,
          doneReminder: undefined,
          command,
          clientMessageId: event.clientMessageId,
        };

        return {
          ...current,
          replies: withEntry(current.replies, key, [...(current.replies.get(key) ?? []), reply]),
        };
      });
    }
  }

  async #ack() {
    await this.#api.postSignedIn("/api/stream/ack", {}, SOkBody);
  }
}
