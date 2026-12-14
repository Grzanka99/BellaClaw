import type { TOption } from "@bellaclaw/shared";
import type { ChatRepository } from "../../data/ChatRepository";
import { derived, type TState } from "../../data/State";
import { BELLACLAW_CHAT_ID, type EBotIcon, type EChatIcon } from "../../model/Chat";

// One row of the chat list. A plain chat with no messages is not listed. isUnread: the newest row
// is newer than what was seen with the chat open
type TChatSummary = { id: string; isUnread: boolean };

// lastMessage is the text of the chat's newest row, undefined while it has none
export type TBellaClawSummary = TChatSummary & { lastMessage: TOption<string> };

// a bot's card: lastMessage as on BellaClaw's
export type TBotSummary = TChatSummary & {
  name: string;
  icon: EBotIcon;
  lastMessage: TOption<string>;
};

// title is undefined for a new chat
export type TPlainChatSummary = TChatSummary & { title: TOption<string>; icon: EChatIcon };

// bots: oldest first
export type THomeUiState = {
  bellaClaw: TBellaClawSummary;
  bots: TBotSummary[];
  chats: TPlainChatSummary[];
};

// The drawer's chat list: read each time the drawer opens, and kept current by the live stream.
export class HomeState {
  readonly #chats: ChatRepository;
  readonly uiState: TState<THomeUiState>;

  constructor(chats: ChatRepository) {
    this.#chats = chats;
    this.uiState = derived([chats.chats, chats.bots, chats.latestMessages, chats.unread], () => {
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
        bellaClaw: {
          id: BELLACLAW_CHAT_ID,
          isUnread: unread.has(BELLACLAW_CHAT_ID),
          lastMessage: latest.get(BELLACLAW_CHAT_ID)?.text,
        },
        bots: chats.bots.value.map((bot) => ({
          id: bot.id,
          name: bot.name,
          icon: bot.icon,
          isUnread: unread.has(bot.id),
          lastMessage: latest.get(bot.id)?.text,
        })),
        chats: plain,
      };
    });
  }

  // the drawer opens: read the list
  refresh() {
    return this.#chats.refreshList();
  }
}

// How far the pinned cards have shrunk, from 0 (full) to 1 (one line), with the list scrolled
// scroll out of its maxScroll, over the first range. A list that cannot scroll minScroll leaves
// the cards full; one that ends before the range does leaves them partly shrunk at its end
export function cardShrink(
  scroll: number,
  maxScroll: number,
  range: number,
  minScroll: number,
): number {
  if (maxScroll < minScroll) {
    return 0;
  }

  return Math.min(Math.max(scroll / range, 0), 1);
}
