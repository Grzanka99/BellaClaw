import type { TOption } from "@bellaclaw/shared";
import type { TAccountError, TSession } from "../model/Account";
import {
  BELLACLAW_CHAT_ID,
  type EBotIcon,
  isNewChatId,
  type TBot,
  type TChat,
  type TCreateBotResult,
} from "../model/Chat";
import type { TCommandEntry } from "../model/Commands";
import type { TMention } from "../model/Mentions";
import type { TActivityStep, TImageCheck, TMessage, TPickedImage } from "../model/Message";
import { EEffort, EModelRole, type TModelChoice } from "../model/Models";
import type { TSettingsSnapshot } from "../model/Settings";
import { failureOf } from "./AccountRepository";
import { ChatImages } from "./ChatImages";
import { ChatSends } from "./ChatSends";
import {
  AGENT,
  chatIdOf,
  conversationOf,
  emptyChatState,
  iconOf,
  isAssistantChat,
  keyOf,
  messagesOf,
  PLAIN,
  type TChatState,
  toBot,
  toMessage,
  withEntry,
  withoutEntry,
} from "./ChatState";
import { ChatStream } from "./ChatStream";
import { ChatSync } from "./ChatSync";
import type { SessionStore } from "./local/SessionStore";
import { SConversationKeyBody, type TAgentSettingsBody } from "./remote/AgentBodies";
import type { ApiClient } from "./remote/ApiClient";
import type { TApiResult } from "./remote/ApiResult";
import { SConversationCreatedBody, type TConversationBody } from "./remote/ChatBodies";
import { toModelBody } from "./SettingsMapping";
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

// What the page keeps of the plain chats' models, in memory only: the model picked for each, by
// conversation key, and the model a plain chat was last set to or sent with
type TLocalModels = { models: ReadonlyMap<string, TModelChoice>; lastModel: TOption<TModelChoice> };

export type TChatRepositoryOptions = {
  api: ApiClient;
  sessionStore: SessionStore;
  // the account's models and the plain chats' model list, for a chat with no pick
  settings: TState<TSettingsSnapshot>;
  // whether the page is visible: the stream is open while signed in and visible
  foreground: TState<boolean>;
  // the stream's check and lists events: the lists are read again
  onListsChanged: () => void;
  // the stream's check and the research events of BellaClaw's and the bots' chats: that chat's
  // research run is read again
  onResearchChanged: (conversationKey: string) => void;
  // a change of BellaClaw's or a bot's conversation
  onResearchChatChanged: (conversationKey: string) => void;
  // the stream's server events: the server is read again
  onServerChanged: () => void;
  // the stream's check and reminders events: the reminders are read again
  onRemindersChanged: () => void;
  // a dropped stream and a failed read are tried again after it, doubling to 30 s
  retryMs?: number;
};

// The account's conversations from the gateway: the list, history, sends and the live stream, held
// in memory for the current session and dropped when it changes. The newest row seen with each
// chat's screen open is kept in memory too, for unread; the first list read counts as seen. History's images are kept for the
// signed-in session only. Each plain chat's model and the model used last are kept in memory for
// the page's life; a chat with no picked model uses the model used last, else the settings'
// provider and Main model, and has none while neither is known. A send outlives its screen.
export class ChatRepository {
  readonly #api: ApiClient;
  readonly #state = new MutableState<TChatState>(emptyChatState(0));
  readonly #sync: ChatSync;
  readonly #stream: ChatStream;
  readonly #images: ChatImages;
  readonly #sends: ChatSends;
  readonly #settings: TState<TSettingsSnapshot>;
  readonly #local = new MutableState<TLocalModels>({ models: new Map(), lastModel: undefined });
  readonly #sessionStore: SessionStore;
  readonly #foreground: TState<boolean>;
  // the newest row id seen with the chat's screen open, by conversation key
  readonly #lastSeen = new MutableState<ReadonlyMap<string, number>>(new Map());
  #running: TOption<{ session: TSession; controller: AbortController }>;

  // BellaClaw's chat, always there, then the plain chats, the latest active first
  readonly chats: TState<TChat[]>;

  // the bots, oldest first
  readonly bots: TState<TBot[]>;

  // the newest row of each chat that has one, by chat id
  readonly latestMessages: TState<Map<string, TMessage>>;

  // chat ids whose newest row is newer than the newest one seen with the chat's screen open
  readonly unread: TState<Set<string>>;

  // whether the live stream to the server is open
  readonly isStreamOpen: TState<boolean>;

  // the command catalog as last read on a stream's connect; empty until read
  readonly commands: TState<TCommandEntry[]>;

  // the contacts to mention as last read on a stream's connect or a contacts event; empty until read
  readonly mentions: TState<TMention[]>;

  // the chat ids whose screen is open
  readonly openChats: TState<string[]>;

  // whether a chat's newest row turned into a reply after the first list this page read
  readonly hasNewReply: TState<boolean>;

  // the keys of the chats with research, BellaClaw's and each bot's, as the list names them
  readonly researchKeys: TState<ReadonlySet<string>>;

  constructor(options: TChatRepositoryOptions) {
    const retryMs = options.retryMs ?? FIRST_RETRY_MS;
    this.#api = options.api;
    this.#sessionStore = options.sessionStore;
    this.#foreground = options.foreground;
    this.#settings = options.settings;
    this.#sync = new ChatSync(options.api, this.#state, retryMs, MAX_RETRY_MS);
    this.#stream = new ChatStream({
      api: options.api,
      state: this.#state,
      sync: this.#sync,
      forget: (key) => this.#forget(key),
      firstRetryMs: retryMs,
      maxRetryMs: MAX_RETRY_MS,
      onListsChanged: options.onListsChanged,
      onResearchChanged: options.onResearchChanged,
      onResearchChatChanged: options.onResearchChatChanged,
      onServerChanged: options.onServerChanged,
      onRemindersChanged: options.onRemindersChanged,
    });
    this.#images = new ChatImages(options.api, options.sessionStore);
    this.#sends = new ChatSends({
      api: options.api,
      state: this.#state,
      sync: this.#sync,
      images: this.#images,
      modelOf: (key) => this.#modelOf(key),
      setModel: (key, model) => this.#setModel(key, model),
      forget: (key) => this.#forget(key),
    });
    options.sessionStore.session.subscribe(() => {
      this.#state.update((current) => emptyChatState(current.generation + 1));
      this.#images.onSession();
      this.#follow();
    });
    options.foreground.subscribe(() => this.#follow());
    // the newest row id of each conversation in the first list this page reads
    const firstNewest = new MutableState<TOption<ReadonlyMap<string, number>>>(undefined);
    // the first list this page reads counts as seen: a chat is unread only when it changes later
    const unsubscribeFirstList = this.#state.subscribe(() => {
      if (!this.#state.value.isListLoaded) {
        return;
      }

      unsubscribeFirstList();
      const newest = new Map<string, number>();

      for (const conversation of this.#state.value.conversations) {
        newest.set(conversation.conversationKey, conversation.lastMessage?.id ?? -1);
      }

      firstNewest.value = newest;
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
    this.chats = derived([conversations, this.#local, options.settings], () => [
      { kind: "bellaclaw", id: BELLACLAW_CHAT_ID },
      ...this.#plainChats(conversations.value),
    ]);
    this.bots = derived([conversations], () => this.#bots(conversations.value));
    this.latestMessages = derived([this.#state], () => {
      const current = this.#state.value;
      const latest = new Map<string, TMessage>();

      for (const conversation of current.conversations) {
        const chatId = chatIdOf(conversation);
        let row: TOption<TMessage>;

        if (conversation.lastMessage !== undefined) {
          row = toMessage(conversation.lastMessage, chatId);
        } else {
          row = messagesOf({ ...current, replies: new Map() }, chatId).at(-1);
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
    this.hasNewReply = derived([conversations, firstNewest], () => {
      const first = firstNewest.value;

      return (
        first !== undefined &&
        conversations.value.some((conversation) => {
          const row = conversation.lastMessage;

          return (
            row !== undefined &&
            row.author !== "user" &&
            row.id > (first.get(conversation.conversationKey) ?? -1)
          );
        })
      );
    });
    // a new chat's screen keeps its draft id: the created chat's id names its notifications
    const createdChats = derived([this.#state], () => this.#state.value.createdChats);
    this.openChats = derived([this.#sync.openChats, createdChats], () =>
      this.#sync.openChats.value.map((chatId) => createdChats.value.get(chatId) ?? chatId),
    );
    this.isStreamOpen = derived([this.#state], () => this.#state.value.isStreamOpen);
    this.commands = derived([this.#state], () => this.#state.value.commands);
    this.mentions = derived([this.#state], () => this.#state.value.mentions);
    this.researchKeys = derived([conversations], () => {
      const current = this.#state.value;
      const keys = new Set<string>();

      for (const conversation of current.conversations) {
        if (isAssistantChat(current, conversation.conversationKey)) {
          keys.add(conversation.conversationKey);
        }
      }

      return keys;
    });
  }

  // the conversation key of chatId, once the list names it
  conversationKey(chatId: string): TState<TOption<string>> {
    return derived([this.#state], () => keyOf(this.#state.value, chatId));
  }

  // reads the list again; a failure keeps the one held and tries again while the stream runs
  refreshList() {
    return this.#sync.refreshList();
  }

  // The chat once it is known. A plain chat waits for the list, and is missing once the list no
  // longer has it. A new chat is an untitled plain chat until its first send creates it, then the
  // created chat
  chat(chatId: string): TState<TChatLookup> {
    let last: TOption<{ inputs: unknown[]; lookup: TChatLookup }>;

    return derived([this.#state, this.#local, this.#settings], () => {
      const { conversations, isListLoaded, createdChats } = this.#state.value;

      if (chatId === BELLACLAW_CHAT_ID) {
        return BELLACLAW_LOOKUP;
      }

      const settings = this.#settings.value;
      const inputs = [
        conversations,
        createdChats.get(chatId),
        this.#local.value,
        settings.models,
        settings.chatModels,
      ];

      if (last !== undefined && inputs.every((input, index) => input === last?.inputs[index])) {
        return last.lookup;
      }

      let lookup: TChatLookup = { kind: "waiting" };
      let id = chatId;

      if (isNewChatId(chatId)) {
        id = createdChats.get(chatId) ?? chatId;
      }

      const chat =
        this.#plainChats(conversations).find((candidate) => candidate.id === id) ??
        this.#bots(conversations).find((candidate) => candidate.id === id);

      if (id === chatId && isNewChatId(chatId)) {
        lookup = {
          kind: "found",
          chat: {
            kind: "plain",
            id: chatId,
            title: undefined,
            icon: iconOf(chatId),
            model: this.#modelOf(chatId),
          },
        };
      } else if (chat !== undefined) {
        lookup = { kind: "found", chat };
      } else if (isListLoaded) {
        lookup = { kind: "missing" };
      }

      last = { inputs, lookup };

      return lookup;
    });
  }

  // whether chatId's conversation is known and, for a plain chat, its model, so a message can be
  // sent to it
  canSend(chatId: string): TState<boolean> {
    return derived([this.#state, this.#local, this.#settings], () => {
      const key = keyOf(this.#state.value, chatId);

      return (
        key !== undefined &&
        (chatId === BELLACLAW_CHAT_ID ||
          conversationOf(this.#state.value, key)?.kind === AGENT ||
          this.#modelOf(key) !== undefined)
      );
    });
  }

  // The chat's rows, oldest first: history, replies and accepted sends by time, then the sends the
  // server has not accepted
  messages(chatId: string): TState<TMessage[]> {
    let last: TOption<{ inputs: unknown[]; messages: TMessage[] }>;

    return derived([this.#state], () => {
      const current = this.#state.value;
      const key = keyOf(current, chatId);
      let inputs: unknown[] = [undefined, undefined, undefined, undefined, undefined];

      if (key !== undefined) {
        inputs = [
          key,
          current.histories.get(key),
          current.replies.get(key),
          current.pending.get(key),
          current.commands,
        ];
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

  // the picked file ready to send, or why the server would refuse it
  checkImage(file: Blob): TImageCheck {
    return this.#images.check(file);
  }

  // shows text and image at once as pending and sends them; see ChatSends.send
  send(chatId: string, text: string, image: TOption<TPickedImage>): boolean {
    return this.#sends.send(chatId, text, image);
  }

  // sends the failed message messageId again; see ChatSends.retry
  retry(chatId: string, messageId: string) {
    this.#sends.retry(chatId, messageId);
  }

  // picks model for chatId, a new chat's created chat included; it becomes the model used last
  setModel(chatId: string, model: TModelChoice) {
    this.#setModel(this.#state.value.createdChats.get(chatId) ?? chatId, model);
  }

  // forgets the model picked in the new chat newChatId, closed without a send
  forgetNewChat(newChatId: string) {
    this.#forget(newChatId);
  }

  // creates a bot and reads the list, so its chat is known once this answers
  async createBot(
    name: string,
    icon: EBotIcon,
    description: string,
    instructions: string,
    model: TModelChoice,
  ): Promise<TCreateBotResult> {
    const body: TAgentSettingsBody = {
      name,
      icon,
      instructions,
      description,
      model: toModelBody(model),
    };
    const result = await this.#api.postSignedIn("/api/agents", body, SConversationCreatedBody);

    if (result.kind !== "success") {
      return { kind: "failed", error: failureOf(result) };
    }

    await this.#sync.refreshList();

    return { kind: "created", chatId: result.value.conversationKey };
  }

  // stores every setting of bot and reads the list; undefined once done, else why not
  async changeBot(bot: TBot): Promise<TOption<TAccountError>> {
    const body: TAgentSettingsBody = {
      name: bot.name,
      icon: bot.icon,
      instructions: bot.instructions,
      description: bot.description,
      model: toModelBody(bot.model),
    };

    return this.#afterChange(
      await this.#api.putSignedIn(`/api/agents/${bot.id}`, body, SConversationKeyBody),
    );
  }

  // deletes the bot chatId with its history and reads the list; undefined once done, else why not
  async deleteBot(chatId: string): Promise<TOption<TAccountError>> {
    return this.#afterChange(
      await this.#api.deleteSignedIn(`/api/conversations/${chatId}`, SConversationKeyBody),
    );
  }

  async #afterChange(result: TApiResult<unknown>): Promise<TOption<TAccountError>> {
    if (result.kind !== "success") {
      return failureOf(result);
    }

    await this.#sync.refreshList();

    return undefined;
  }

  #setModel(key: string, model: TModelChoice) {
    this.#local.update((local) => ({
      models: withEntry(local.models, key, model),
      lastModel: model,
    }));
  }

  // forgets key's pick and what was seen of it
  #forget(key: string) {
    this.#local.update((local) => ({ ...local, models: withoutEntry(local.models, key) }));
    this.#lastSeen.update((seen) => withoutEntry(seen, key));
  }

  // the bots of list, oldest first
  #bots(list: TConversationBody[]): TBot[] {
    return list
      .filter((conversation) => conversation.kind === AGENT)
      .sort((left, right) => left.createdAt - right.createdAt)
      .map((conversation) =>
        toBot(conversation.conversationKey, conversation.title, conversation.agent),
      );
  }

  // the plain chats of list, in its order
  #plainChats(list: TConversationBody[]): TChat[] {
    return list
      .filter((conversation) => conversation.kind === PLAIN)
      .map((conversation) => ({
        kind: "plain",
        id: conversation.conversationKey,
        title: conversation.title,
        icon: iconOf(conversation.conversationKey),
        model: this.#modelOf(conversation.conversationKey),
      }));
  }

  // The model picked for key, else the model used last unless the loaded list refuses it, else the
  // account's provider and Main model at Main's effort; for the model's default effort, Medium if
  // the model lists it, else its first. Undefined while none of them is known
  #modelOf(key: string): TOption<TModelChoice> {
    const local = this.#local.value;
    const settings = this.#settings.value;
    const picked = local.models.get(key);

    if (picked !== undefined) {
      return picked;
    }

    const last = local.lastModel;

    if (
      last !== undefined &&
      (settings.chatModels.kind !== "loaded" ||
        settings.chatModels.value.some(
          (provider) =>
            provider.isUsable &&
            provider.id === last.providerId &&
            provider.models.some(
              (model) => model.id === last.model && model.efforts.includes(last.effort),
            ),
        ))
    ) {
      return last;
    }

    if (settings.models.kind !== "loaded") {
      return undefined;
    }

    const models = settings.models.value;
    const main = models.roles[EModelRole.Main];

    if (main === undefined) {
      return undefined;
    }

    const efforts = models.models.find((model) => model.id === main.model)?.efforts ?? [];
    let effort = main.effort;

    if (effort === undefined && efforts.includes(EEffort.Medium)) {
      effort = EEffort.Medium;
    }

    effort = effort ?? efforts[0];

    if (effort === undefined) {
      return undefined;
    }

    return { providerId: models.providerId, model: main.model, effort };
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
