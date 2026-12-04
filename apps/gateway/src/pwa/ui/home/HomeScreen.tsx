/** @jsxImportSource hono/jsx/dom */
import { useEffect } from "hono/jsx/dom";
import { strings } from "../../strings";
import { IconButton } from "../components/Buttons";
import { Icon } from "../components/Icon";
import { SectionHeader } from "../components/ListItem";
import { TopBar } from "../components/TopBar";
import { useBackCloses } from "../components/useBackCloses";
import { useStateValue } from "../components/useStateValue";
import { AddToHomeScreenSheet } from "./AddToHomeScreenSheet";
import { BellaClawRow, PlainChatRow } from "./ChatRows";
import type { HomeState } from "./HomeState";
import { InstallCard } from "./InstallCard";
import type { InstallState } from "./InstallState";

type THomeScreenProps = {
  state: HomeState;
  install: InstallState;
  // true while Home is the screen on top: the list is read each time it becomes so
  isOnTop: boolean;
  onOpenChat: (chatId: string) => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
};

// The chat list
export function HomeScreen({
  state,
  install,
  isOnTop,
  onOpenChat,
  onNewChat,
  onOpenSettings,
}: THomeScreenProps) {
  const ui = useStateValue(state.uiState);
  const offer = useStateValue(install.uiState);

  useBackCloses(offer.showHomeScreenSheet && isOnTop, () => install.dismissSheetForNow());

  useEffect(() => {
    if (isOnTop) {
      state.refresh();
    }
  }, [isOnTop]);

  return (
    <div class="screen">
      <TopBar
        title={strings.home_title}
        actions={
          <IconButton icon="settings" label={strings.settings_title} onClick={onOpenSettings} />
        }
      />
      <div class="screen-content home-list">
        {offer.showCard && (
          <InstallCard
            onInstall={() => install.install()}
            onDismiss={() => install.dismissCard()}
          />
        )}
        <BellaClawRow summary={ui.bellaClaw} onClick={() => onOpenChat(ui.bellaClaw.id)} />
        <SectionHeader text={strings.home_chats} />
        {ui.chats.map((chat) => (
          <PlainChatRow key={chat.id} summary={chat} onClick={() => onOpenChat(chat.id)} />
        ))}
      </div>
      <button class="extended-fab" type="button" onClick={onNewChat}>
        <Icon name="edit_note" />
        {strings.action_new_chat}
      </button>
      {offer.showHomeScreenSheet && (
        <AddToHomeScreenSheet
          onNotNow={() => install.dismissSheetForNow()}
          onGotIt={() => install.dismissSheetForGood()}
        />
      )}
    </div>
  );
}
