/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useRef } from "hono/jsx/dom";
import { strings } from "../../strings";
import { Dot } from "../components/BellaClawAvatar";
import { IconButton } from "../components/Buttons";
import { CHAT_ICON_SYMBOLS } from "../components/ChatIcons";
import { Icon } from "../components/Icon";
import { useStateValue } from "../components/useStateValue";
import { BotGroup, CARD_SHRINK, PLUS_GONE } from "./BotGroup";
import { cardShrink, type HomeState } from "./HomeState";
import { InstallCard } from "./InstallCard";
import type { InstallState } from "./InstallState";

// the cards shrink over the list's first 120 px of scroll, or over the 28 px each card loses when that is more, so
// the group never shrinks further than the list has scrolled; a list that cannot scroll 120 px leaves them full
const SHRINK_RANGE = 120;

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

// The full-screen drawer under the chat: the bot group pinned under the title, the plain chats
// newest first scrolling under it, and Settings and New chat floating over the list's bottom.
// Scrolling the list shrinks the cards through --k. The item of frontChatId is highlighted; the
// others show a dot while unread. Chrome's install card is the list's first item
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
  const drawer = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // set straight on the element, as the drawer drag sets its progress: no render per frame
  function updateShrink() {
    const element = list.current;
    const root = drawer.current;

    if (element === null || root === null) {
      return;
    }

    const k = cardShrink(
      element.scrollTop,
      element.scrollHeight - element.clientHeight,
      Math.max(SHRINK_RANGE, CARD_SHRINK * (1 + ui.bots.length)),
      SHRINK_RANGE,
    );
    root.style.setProperty("--k", String(k));
    root.classList.toggle("plus-gone", k >= PLUS_GONE);
  }

  // the list's room for the group
  useEffect(() => {
    drawer.current?.style.setProperty("--cards", String(1 + ui.bots.length));
  }, [ui.bots.length]);

  // the list's length and its room for the group change what it can scroll
  useEffect(updateShrink, [ui.chats.length, ui.bots.length, offer.showCard]);

  return (
    <div ref={drawer} class="home-drawer">
      <div class="drawer-head">
        <h1 class="drawer-title">{strings.bellaclaw_name}</h1>
        <IconButton icon="close" label={strings.action_close_menu} onClick={onClose} />
      </div>
      {/* the list fills the rest and never moves; the cards are drawn over its top, from inside
          it, so a drag on them scrolls it */}
      <div class="drawer-body">
        <div ref={list} class="drawer-list" onScroll={updateShrink}>
          <div class="drawer-top">
            <div class="drawer-top-fade" />
            <BotGroup
              state={ui}
              frontChatId={frontChatId}
              onOpenChat={onOpenChat}
              onNewBot={onNewBot}
            />
          </div>
          <div class="drawer-items">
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
        </div>
        <div class="drawer-fade" />
        <button
          class="drawer-settings"
          type="button"
          aria-label={strings.settings_title}
          onClick={onOpenSettings}
        >
          <Icon name="settings" />
        </button>
        <button class="drawer-new-chat" type="button" onClick={onNewChat}>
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

// A chat's 56 px pill, in the chat's own colours and regular weight; a dot shows while it is
// unread and not in front
function DrawerItem({ icon, label, isSelected, isUnread, onClick }: TDrawerItemProps) {
  let classes = "drawer-item";

  if (isSelected) {
    classes += " selected";
  }

  let current: TOption<"page">;

  if (isSelected) {
    current = "page";
  }

  return (
    <button class={classes} type="button" aria-current={current} onClick={onClick}>
      <Icon name={icon} />
      <span class="drawer-item-label">{label}</span>
      {isUnread && !isSelected && <Dot label={strings.unread} />}
    </button>
  );
}
