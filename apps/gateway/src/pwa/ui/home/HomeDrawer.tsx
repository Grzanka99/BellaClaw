/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useRef } from "hono/jsx/dom";
import { strings } from "../../strings";
import { CHAT_ICON_SYMBOLS } from "../components/ChatIcons";
import { Icon } from "../components/Icon";
import { useStateValue } from "../components/useStateValue";
import { BotGroup, PLUS_GONE } from "./BotGroup";
import { CARD_SHRINK, cardShrink, type HomeState } from "./HomeState";
import { InstallCard } from "./InstallCard";
import type { InstallState } from "./InstallState";

// the list fades in under the cards over up to 40 px, as far as it has gone under them
const TOP_FADE = 40;

type THomeDrawerProps = {
  state: HomeState;
  install: InstallState;
  // the chat in front, whose item is highlighted
  frontChatId: string;
  onOpenChat: (chatId: string) => void;
  onNewChat: () => void;
  onNewBot: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
};

// The full-screen drawer under the chat: the bot group pinned at the top, the plain chats newest
// first scrolling under it, and Close with Settings and New chat floating over the list's bottom.
// Scrolling the list shrinks the cards through --k. The item of frontChatId is highlighted; an
// unread one is bold. Chrome's install card is the list's first item
export function HomeDrawer({
  state,
  install,
  frontChatId,
  onOpenChat,
  onNewChat,
  onNewBot,
  onOpenSettings,
  onClose,
}: THomeDrawerProps) {
  const ui = useStateValue(state.uiState);
  const offer = useStateValue(install.uiState);
  const list = useRef<HTMLDivElement>(null);
  const cards = 1 + ui.bots.length;

  // set straight on the element, as the drawer drag sets its progress: no render per frame
  function updateShrink() {
    const element = list.current;

    if (element === null) {
      return;
    }

    const k = cardShrink(element.scrollTop, cards);
    element.style.setProperty("--k", String(k));
    // nothing goes under the cards until they have shrunk, so the fade grows only with the scroll past that
    const fade = Math.min(Math.max(element.scrollTop - CARD_SHRINK * cards, 0), TOP_FADE);
    element.style.setProperty("--fade", `${fade}px`);
    element.classList.toggle("plus-gone", k >= PLUS_GONE);
  }

  useEffect(() => {
    list.current?.style.setProperty("--cards", String(cards));
    updateShrink();
  }, [cards]);

  return (
    <div class="home-drawer">
      <div ref={list} class="drawer-list" onScroll={updateShrink}>
        <BotGroup
          state={ui}
          frontChatId={frontChatId}
          onOpenChat={onOpenChat}
          onNewBot={onNewBot}
        />
        {offer.showCard && (
          <InstallCard
            onInstall={() => install.install()}
            onDismiss={() => install.dismissCard()}
          />
        )}
        <h2 class="drawer-section">{strings.home_chats}</h2>
        {ui.chats.map((chat) => (
          <DrawerItem
            key={chat.id}
            icon={CHAT_ICON_SYMBOLS[chat.icon]}
            label={chat.title ?? strings.new_chat_title}
            isSelected={frontChatId === chat.id}
            isUnread={chat.isUnread}
            onClick={() => onOpenChat(chat.id)}
          />
        ))}
      </div>
      <div class="drawer-fade" />
      <div class="drawer-foot">
        <button
          class="drawer-close"
          type="button"
          aria-label={strings.action_close_menu}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        <button
          class="drawer-settings"
          type="button"
          aria-label={strings.settings_title}
          onClick={onOpenSettings}
        >
          <Icon name="settings" />
        </button>
        <button class="drawer-new-chat emph" type="button" onClick={onNewChat}>
          <Icon name="edit_note" />
          {strings.action_new_chat}
        </button>
      </div>
    </div>
  );
}

type TDrawerItemProps = {
  icon: string;
  label: string;
  isSelected: boolean;
  isUnread: boolean;
  onClick: () => void;
};

// A chat's 54 px pill; while it is unread and not in front it is bold with a primary icon, and
// screen readers hear "unread"
function DrawerItem({ icon, label, isSelected, isUnread, onClick }: TDrawerItemProps) {
  let classes = "drawer-item";

  if (isSelected) {
    classes += " selected";
  }

  const isBold = isUnread && !isSelected;

  if (isBold) {
    classes += " unread";
  }

  let current: TOption<"page">;

  if (isSelected) {
    current = "page";
  }

  let role: TOption<string>;
  let unread: TOption<string>;

  if (isBold) {
    role = "img";
    unread = strings.unread;
  }

  return (
    <button class={classes} type="button" aria-current={current} onClick={onClick}>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is img whenever the label is set */}
      <span class="drawer-item-icon" role={role} aria-label={unread}>
        <Icon name={icon} />
      </span>
      <span class="drawer-item-label">{label}</span>
    </button>
  );
}
