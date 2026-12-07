/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { strings } from "../../strings";
import { Dot } from "../components/BellaClawAvatar";
import { IconButton } from "../components/Buttons";
import { CHAT_ICON_SYMBOLS } from "../components/ChatIcons";
import { Icon } from "../components/Icon";
import { useStateValue } from "../components/useStateValue";
import type { HomeState } from "./HomeState";
import { InstallCard } from "./InstallCard";
import type { InstallState } from "./InstallState";

type THomeDrawerProps = {
  state: HomeState;
  install: InstallState;
  // the chat in front, whose item is highlighted
  frontChatId: string;
  onOpenChat: (chatId: string) => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
};

// The full-screen drawer under the chat: BellaClaw, New chat, the plain chats newest first, and
// Settings at the bottom. The item of frontChatId is highlighted; the others show a dot while
// unread. Chrome's install card sits at the top of the list
export function HomeDrawer({
  state,
  install,
  frontChatId,
  onOpenChat,
  onNewChat,
  onOpenSettings,
  onClose,
}: THomeDrawerProps) {
  const ui = useStateValue(state.uiState);
  const offer = useStateValue(install.uiState);

  return (
    <div class="home-drawer">
      <div class="drawer-head">
        <h1 class="drawer-title">{strings.bellaclaw_name}</h1>
        <IconButton icon="close" label={strings.action_close_menu} onClick={onClose} />
      </div>
      <div class="drawer-list">
        {offer.showCard && (
          <InstallCard
            onInstall={() => install.install()}
            onDismiss={() => install.dismissCard()}
          />
        )}
        <DrawerItem
          icon="smart_toy"
          isFilled
          label={strings.bellaclaw_name}
          isSelected={frontChatId === ui.bellaClaw.id}
          isUnread={ui.bellaClaw.isUnread}
          onClick={() => onOpenChat(ui.bellaClaw.id)}
        />
        <DrawerItem icon="edit_note" label={strings.action_new_chat} onClick={onNewChat} />
        <h2 class="drawer-section">{strings.home_chats}</h2>
        {ui.chats.map((chat) => (
          <DrawerItem
            key={chat.id}
            icon={CHAT_ICON_SYMBOLS[chat.icon]}
            label={chat.title ?? strings.new_chat_title}
            isSelected={frontChatId === chat.id}
            isUnread={chat.isUnread}
            isChat
            onClick={() => onOpenChat(chat.id)}
          />
        ))}
      </div>
      <div class="drawer-foot">
        <DrawerItem icon="settings" label={strings.settings_title} onClick={onOpenSettings} />
      </div>
    </div>
  );
}

type TDrawerItemProps = {
  icon: string;
  isFilled?: boolean;
  label: string;
  isSelected?: boolean;
  isUnread?: boolean;
  isChat?: boolean;
  onClick: () => void;
};

// A 56 px pill. A chat's item has the chat's own colours and regular weight; a dot shows while it
// is unread and not in front
function DrawerItem({
  icon,
  isFilled,
  label,
  isSelected,
  isUnread,
  isChat,
  onClick,
}: TDrawerItemProps) {
  let classes = "drawer-item";

  if (isSelected === true) {
    classes += " selected";
  }

  if (isChat === true) {
    classes += " chat";
  }

  let current: TOption<"page">;

  if (isSelected === true) {
    current = "page";
  }

  return (
    <button class={classes} type="button" aria-current={current} onClick={onClick}>
      <Icon name={icon} filled={isFilled} />
      <span class="drawer-item-label">{label}</span>
      {isUnread === true && isSelected !== true && <Dot label={strings.unread} />}
    </button>
  );
}
