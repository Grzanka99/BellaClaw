import type { TOption } from "@bellaclaw/shared";
import { BELLACLAW_CHAT_ID, EChatIcon, type TChat } from "../model/Chat";
import { EAuthor, type TMessage } from "../model/Message";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import { SConversationsBody, type TConversationBody } from "./remote/ChatBodies";
import { derived, MutableState, type TState } from "./State";

const BELLA = "bella";

// The gateway's conversations as the chat list shows them. The list belongs to one session: when
// the session changes (sign-in, sign-out, a 401) it is emptied, and an answer applies only to the
// session that asked for it.
export class ChatRepository {
  readonly #api: ApiClient;
  readonly #sessionStore: SessionStore;
  readonly #conversations = new MutableState<TConversationBody[]>([]);

  // BellaClaw's chat, always there, then the plain chats, the latest active first
  readonly chats: TState<TChat[]>;

  // the newest row of each chat that has one, by chat id
  readonly latestMessages: TState<Map<string, TMessage>>;

  constructor(api: ApiClient, sessionStore: SessionStore) {
    this.#api = api;
    this.#sessionStore = sessionStore;
    sessionStore.session.subscribe(() => {
      this.#conversations.value = [];
    });
    this.chats = derived([this.#conversations], () => {
      const plain: TChat[] = this.#conversations.value
        .filter((conversation) => conversation.kind !== BELLA)
        .map((conversation) => ({
          kind: "plain",
          id: conversation.conversationKey,
          title: conversation.title,
          icon: iconOf(conversation.conversationKey),
        }));

      return [{ kind: "bellaclaw", id: BELLACLAW_CHAT_ID }, ...plain];
    });
    this.latestMessages = derived([this.#conversations], () => {
      const latest = new Map<string, TMessage>();

      for (const conversation of this.#conversations.value) {
        const row = conversation.lastMessage;

        if (row === undefined) {
          continue;
        }

        // the Bella conversation is always BELLACLAW_CHAT_ID
        let chatId = conversation.conversationKey;

        if (conversation.kind === BELLA) {
          chatId = BELLACLAW_CHAT_ID;
        }

        let author = EAuthor.Assistant;

        if (row.author === "user") {
          author = EAuthor.User;
        }

        latest.set(chatId, {
          id: String(row.id),
          chatId,
          author,
          text: row.text,
          sentAt: row.createdAt,
        });
      }

      return latest;
    });
  }

  // reads the list again; a failure keeps the one held
  async refreshList() {
    const session = this.#sessionStore.session.value;
    const result = await this.#api.getSignedIn("/api/conversations", SConversationsBody);

    if (result.kind === "success" && this.#sessionStore.session.value === session) {
      this.#conversations.value = result.value.conversations;
    }
  }
}

const ICONS = Object.values(EChatIcon);

// Derived from the key, so it stays the same across starts and matches the Android app's choice:
// Java's String.hashCode, then floorMod.
export function iconOf(conversationKey: string): EChatIcon {
  let hash = 0;

  for (let index = 0; index < conversationKey.length; index++) {
    hash = (Math.imul(hash, 31) + conversationKey.charCodeAt(index)) | 0;
  }

  const icon: TOption<EChatIcon> = ICONS[((hash % ICONS.length) + ICONS.length) % ICONS.length];

  return icon ?? EChatIcon.Code;
}
