import type { TOption } from "@bellaclaw/shared";
import type { ChatRepository } from "../../data/ChatRepository";
import { derived, type TState } from "../../data/State";
import { BELLACLAW_CHAT_ID, type EChatIcon } from "../../model/Chat";

// One row of the chat list. A plain chat with no messages is not listed. isUnread: the newest row
// is newer than what was seen with the chat open
export type TBellaClawSummary = { id: string; isUnread: boolean };

// title is undefined for a new chat
export type TPlainChatSummary = TBellaClawSummary & { title: TOption<string>; icon: EChatIcon };

export type THomeUiState = { bellaClaw: TBellaClawSummary; chats: TPlainChatSummary[] };

// The drawer's chat list: read each time the drawer opens, and kept current by the live stream.
export class HomeState {
  readonly #chats: ChatRepository;
  readonly uiState: TState<THomeUiState>;

  constructor(chats: ChatRepository) {
    this.#chats = chats;
    this.uiState = derived([chats.chats, chats.latestMessages, chats.unread], () => {
      const latest = chats.latestMessages.value;
      const unread = chats.unread.value;
      const plain: TPlainChatSummary[] = [];

      // the repository's order: the latest active first. A chat with no message yet is left out
      for (const chat of chats.chats.value) {
        if (chat.kind === "plain" && latest.has(chat.id)) {
          plain.push({
            id: chat.id,
            title: chat.title,
            icon: chat.icon,
            isUnread: unread.has(chat.id),
          });
        }
      }

      return {
        bellaClaw: { id: BELLACLAW_CHAT_ID, isUnread: unread.has(BELLACLAW_CHAT_ID) },
        chats: plain,
      };
    });
  }

  // the drawer opens: read the list
  refresh() {
    return this.#chats.refreshList();
  }
}
