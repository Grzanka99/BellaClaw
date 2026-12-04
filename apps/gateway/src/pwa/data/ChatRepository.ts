import type { TOption } from "@bellaclaw/shared";
import type { TSession } from "../model/Account";
import { BELLACLAW_CHAT_ID, type TChat } from "../model/Chat";
import type { TActivityStep, TMessage } from "../model/Message";
import { ChatImages } from "./ChatImages";
import {
  BELLA,
  chatIdOf,
  emptyChatState,
  iconOf,
  keyOf,
  messagesOf,
  type TChatState,
  toMessage,
} from "./ChatState";
import { ChatStream } from "./ChatStream";
import { ChatSync } from "./ChatSync";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import type { TConversationBody } from "./remote/ChatBodies";
import { derived, MutableState, type TState } from "./State";

const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

// a chat as its screen looks it up: waiting while the list is not read and it is not in it,
// missing once the read list does not have it (it was deleted)
export type TChatLookup =
  | { kind: "waiting" }
  | { kind: "missing" }
  | { kind: "found"; chat: TChat };

const BELLACLAW_LOOKUP: TChatLookup = {
  kind: "found",
  chat: { kind: "bellaclaw", id: BELLACLAW_CHAT_ID },
};

export type TChatRepositoryOptions = {
  api: ApiClient;
  sessionStore: SessionStore;
  // whether the page is visible: the stream is open while signed in and visible
  foreground: TState<boolean>;
  // the stream's check and lists events: the lists are read again
  onListsChanged: () => void;
  // a dropped stream and a failed read are tried again after it, doubling to 30 s
  retryMs?: number;
};

// The account's conversations from the gateway: the list, history and the live stream, held in
// memory for the current session and dropped when it changes. The newest row seen with each
// chat's screen open is kept in memory too, for unread; the first list read counts as seen. History's images are kept for the
// signed-in session only.
export class ChatRepository {
  readonly #state = new MutableState<TChatState>(emptyChatState(0));
  readonly #sync: ChatSync;
  readonly #stream: ChatStream;
  readonly #images: ChatImages;
  readonly #sessionStore: SessionStore;
  readonly #foreground: TState<boolean>;
  // the newest row id seen with the chat's screen open, by conversation key
  readonly #lastSeen = new MutableState<ReadonlyMap<string, number>>(new Map());
  #running: TOption<{ session: TSession; controller: AbortController }>;

  // BellaClaw's chat, always there, then the plain chats, the latest active first
  readonly chats: TState<TChat[]>;

  // the newest row of each chat that has one, by chat id
  readonly latestMessages: TState<Map<string, TMessage>>;

  // chat ids whose newest row is newer than the newest one seen with the chat's screen open
  readonly unread: TState<Set<string>>;

  // whether the live stream to the server is open
  readonly isStreamOpen: TState<boolean>;

  constructor(options: TChatRepositoryOptions) {
    const retryMs = options.retryMs ?? FIRST_RETRY_MS;
    this.#sessionStore = options.sessionStore;
    this.#foreground = options.foreground;
    this.#sync = new ChatSync(options.api, this.#state, retryMs, MAX_RETRY_MS);
    this.#stream = new ChatStream({
      api: options.api,
      state: this.#state,
      sync: this.#sync,
      forget: (key) => {
        this.#lastSeen.update((seen) => {
          const next = new Map(seen);
          next.delete(key);

          return next;
        });
      },
      firstRetryMs: retryMs,
      maxRetryMs: MAX_RETRY_MS,
      onListsChanged: options.onListsChanged,
    });
    this.#images = new ChatImages(options.api, options.sessionStore);
    options.sessionStore.session.subscribe(() => {
      this.#state.update((current) => emptyChatState(current.generation + 1));
      this.#images.onSession();
      this.#follow();
    });
    options.foreground.subscribe(() => this.#follow());
    // the first list this page reads counts as seen: a chat is unread only when it changes later
    const unsubscribeFirstList = this.#state.subscribe(() => {
      if (!this.#state.value.isListLoaded) {
        return;
      }

      unsubscribeFirstList();
      this.#lastSeen.update((seen) => {
        const next = new Map(seen);

        for (const conversation of this.#state.value.conversations) {
          const newest = conversation.lastMessage?.id;

          if (newest !== undefined && newest > (next.get(conversation.conversationKey) ?? -1)) {
            next.set(conversation.conversationKey, newest);
          }
        }

        return next;
      });
    });
    const conversations = derived([this.#state], () => this.#state.value.conversations);
    this.chats = derived([conversations], () => [
      { kind: "bellaclaw", id: BELLACLAW_CHAT_ID },
      ...plainChats(conversations.value),
    ]);
    this.latestMessages = derived([this.#state], () => {
      const current = this.#state.value;
      const latest = new Map<string, TMessage>();

      for (const conversation of current.conversations) {
        const chatId = chatIdOf(conversation);
        let row: TOption<TMessage>;

        if (conversation.lastMessage !== undefined) {
          row = toMessage(conversation.lastMessage, chatId);
        } else {
          row = messagesOf(current, chatId).at(-1);
        }

        if (row !== undefined) {
          latest.set(chatId, row);
        }
      }

      return latest;
    });
    this.unread = derived([conversations, this.#lastSeen], () => {
      const unread = new Set<string>();

      for (const conversation of conversations.value) {
        const newest = conversation.lastMessage?.id;

        if (
          newest !== undefined &&
          newest > (this.#lastSeen.value.get(conversation.conversationKey) ?? -1)
        ) {
          unread.add(chatIdOf(conversation));
        }
      }

      return unread;
    });
    this.isStreamOpen = derived([this.#state], () => this.#state.value.isStreamOpen);
  }

  // reads the list again; a failure keeps the one held and tries again while the stream runs
  refreshList() {
    return this.#sync.refreshList();
  }

  // The chat once it is known. A plain chat waits for the list, and is missing once the list no
  // longer has it
  chat(chatId: string): TState<TChatLookup> {
    let last: TOption<{ conversations: TConversationBody[]; lookup: TChatLookup }>;

    return derived([this.#state], () => {
      const { conversations, isListLoaded } = this.#state.value;

      if (chatId === BELLACLAW_CHAT_ID) {
        return BELLACLAW_LOOKUP;
      }

      if (last !== undefined && last.conversations === conversations) {
        return last.lookup;
      }

      let lookup: TChatLookup = { kind: "waiting" };
      const chat = plainChats(conversations).find((candidate) => candidate.id === chatId);

      if (chat !== undefined) {
        lookup = { kind: "found", chat };
      } else if (isListLoaded) {
        lookup = { kind: "missing" };
      }

      last = { conversations, lookup };

      return lookup;
    });
  }

  // The chat's rows, oldest first: history and replies by time
  messages(chatId: string): TState<TMessage[]> {
    let last: TOption<{ inputs: unknown[]; messages: TMessage[] }>;

    return derived([this.#state], () => {
      const current = this.#state.value;
      const key = keyOf(current, chatId);
      let inputs: unknown[] = [undefined, undefined, undefined];

      if (key !== undefined) {
        inputs = [key, current.histories.get(key), current.replies.get(key)];
      }

      if (last !== undefined && inputs.every((input, index) => input === last?.inputs[index])) {
        return last.messages;
      }

      last = { inputs, messages: messagesOf(current, chatId) };

      return last.messages;
    });
  }

  // Opens the chat's screen: its history is brought up to date (now, or with the next list read
  // while the chat is not known or a read failed), and its newest stored row counts as seen while
  // it is open. Returns what closes it
  open(chatId: string): () => void {
    this.#sync.openChats.update((open) => [...open, chatId]);
    const key = keyOf(this.#state.value, chatId);

    if (key !== undefined) {
      void this.#sync.syncHistory(key);
    }

    const markSeen = () => {
      const current = this.#state.value;
      const known = keyOf(current, chatId);

      if (known === undefined) {
        return;
      }

      const newest = current.histories.get(known)?.rows.at(-1)?.id;

      if (newest !== undefined && newest > (this.#lastSeen.value.get(known) ?? -1)) {
        this.#lastSeen.update((seen) => {
          const next = new Map(seen);
          next.set(known, newest);

          return next;
        });
      }
    };
    markSeen();
    const unsubscribe = this.#state.subscribe(markSeen);

    return () => {
      unsubscribe();
      this.#sync.openChats.update((open) => {
        const index = open.indexOf(chatId);

        return [...open.slice(0, index), ...open.slice(index + 1)];
      });
    };
  }

  isTyping(chatId: string): TState<boolean> {
    return derived([this.#state], () => {
      const key = keyOf(this.#state.value, chatId);

      return key !== undefined && this.#state.value.typing.has(key);
    });
  }

  // the steps of the reply in progress in chatId, by start; empty once its typing ends
  liveSteps(chatId: string): TState<TActivityStep[]> {
    let last: TOption<{ steps: unknown; sorted: TActivityStep[] }>;

    return derived([this.#state], () => {
      const current = this.#state.value;
      const key = keyOf(current, chatId);
      let steps: TOption<ReadonlyMap<string, TActivityStep>>;

      if (key !== undefined) {
        steps = current.steps.get(key);
      }

      if (last !== undefined && last.steps === steps) {
        return last.sorted;
      }

      last = {
        steps,
        sorted: [...(steps?.values() ?? [])].sort(
          (left, right) => left.startedAt - right.startedAt,
        ),
      };

      return last.sorted;
    });
  }

  // loads the page of rows older than the chat's oldest, if there is one and it is not loading
  loadOlder(chatId: string) {
    const key = keyOf(this.#state.value, chatId);

    if (key !== undefined) {
      this.#sync.loadOlder(key);
    }
  }

  // the image mediaId of chatId; undefined when the server no longer keeps it or it cannot be
  // fetched now
  async image(chatId: string, mediaId: string): Promise<TOption<Blob>> {
    const key = keyOf(this.#state.value, chatId);

    if (key === undefined) {
      return undefined;
    }

    return this.#images.blob(key, mediaId);
  }

  // the stream runs while signed in and the page is visible; a session change starts it anew
  #follow() {
    const session = this.#sessionStore.session.value;
    const shouldRun = session !== undefined && this.#foreground.value;
    const running = this.#running;

    if (running !== undefined && (!shouldRun || running.session !== session)) {
      running.controller.abort();
      this.#running = undefined;
    }

    if (session === undefined || !shouldRun || this.#running !== undefined) {
      return;
    }

    const controller = new AbortController();
    this.#running = { session, controller };
    void this.#stream.run(controller.signal).finally(() => {
      if (this.#running?.controller === controller) {
        this.#running = undefined;
      }
    });
  }
}

// the plain chats of list, in its order
function plainChats(list: TConversationBody[]): TChat[] {
  return list
    .filter((conversation) => conversation.kind !== BELLA)
    .map((conversation) => ({
      kind: "plain",
      id: conversation.conversationKey,
      title: conversation.title,
      icon: iconOf(conversation.conversationKey),
    }));
}
