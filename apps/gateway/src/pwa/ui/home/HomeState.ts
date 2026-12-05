import type { TOption } from "@bellaclaw/shared";
import type { ChatRepository } from "../../data/ChatRepository";
import { derived, type TState } from "../../data/State";
import { BELLACLAW_CHAT_ID, type EChatIcon } from "../../model/Chat";

// One row of the chat list. preview and lastActivity (epoch ms) are undefined for a chat with no
// messages (only BellaClaw's: a plain chat with none is not listed); preview is empty when the
// newest message is images only.
export type TBellaClawSummary = {
  id: string;
  preview: TOption<string>;
  lastActivity: TOption<number>;
  isUnread: boolean;
};

// title is undefined for a new chat
export type TPlainChatSummary = TBellaClawSummary & { title: TOption<string>; icon: EChatIcon };

export type THomeUiState = { bellaClaw: TBellaClawSummary; chats: TPlainChatSummary[] };

// The chat list: read when Home opens and each time it shows again, and kept current by the live
// stream.
export class HomeState {
  readonly #chats: ChatRepository;
  readonly uiState: TState<THomeUiState>;

  constructor(chats: ChatRepository) {
    this.#chats = chats;
    this.uiState = derived([chats.chats, chats.latestMessages, chats.unread], () => {
      const latest = chats.latestMessages.value;
      const unread = chats.unread.value;
      const bellaClaw = latest.get(BELLACLAW_CHAT_ID);
      const plain: TPlainChatSummary[] = [];

      // the repository's order: the latest active first. A chat with no message yet is left out
      for (const chat of chats.chats.value) {
        const last = latest.get(chat.id);

        if (chat.kind === "plain" && last !== undefined) {
          plain.push({
            id: chat.id,
            title: chat.title,
            icon: chat.icon,
            preview: last.text,
            lastActivity: last.sentAt,
            isUnread: unread.has(chat.id),
          });
        }
      }

      return {
        bellaClaw: {
          id: BELLACLAW_CHAT_ID,
          preview: bellaClaw?.text,
          lastActivity: bellaClaw?.sentAt,
          isUnread: unread.has(BELLACLAW_CHAT_ID),
        },
        chats: plain,
      };
    });
  }

  // Home shows (again): read the list
  refresh() {
    return this.#chats.refreshList();
  }
}
