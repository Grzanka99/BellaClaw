/** @jsxImportSource hono/jsx/dom */

import type { EBotIcon } from "../../model/Chat";
import { strings } from "../../strings";
import { BellaClawAvatar, BotAvatar, botColors } from "../components/BellaClawAvatar";
import { IconButton } from "../components/Buttons";
import { TopBar } from "../components/TopBar";

// BellaClaw's bar: the menu button, avatar, name and the stream dot. Transparent: it sits on the frosted header
export function BellaClawTopBar({
  isStreamOpen,
  onOpenMenu,
}: {
  isStreamOpen: boolean;
  onOpenMenu: () => void;
}) {
  return (
    <header class="top-bar with-navigation bellaclaw-top-bar">
      <IconButton icon="menu" label={strings.action_open_menu} onClick={onOpenMenu} />
      <BellaClawAvatar />
      <h1 class="top-bar-title">{strings.bellaclaw_name}</h1>
      {isStreamOpen && <span class="dot online" aria-hidden="true" />}
    </header>
  );
}

// A bot's bar, as BellaClaw's with the bot's avatar (its icon, in the colour of its position) and
// name, and the stream dot before the settings button
export function BotTopBar({
  name,
  icon,
  position,
  isStreamOpen,
  onOpenMenu,
  onOpenSettings,
}: {
  name: string;
  icon: EBotIcon;
  position: number;
  isStreamOpen: boolean;
  onOpenMenu: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <header class="top-bar with-navigation bot-top-bar">
      <IconButton icon="menu" label={strings.action_open_menu} onClick={onOpenMenu} />
      <BotAvatar icon={icon} color={botColors(position)} />
      <h1 class="top-bar-title">{name}</h1>
      {isStreamOpen && <span class="dot online" aria-hidden="true" />}
      <IconButton icon="settings" label={strings.action_bot_settings} onClick={onOpenSettings} />
    </header>
  );
}

// A plain chat's bar: the menu button, title and the model action
export function PlainChatTopBar({
  title,
  onOpenMenu,
  onOpenModelPicker,
}: {
  title: string;
  onOpenMenu: () => void;
  onOpenModelPicker: () => void;
}) {
  return (
    <TopBar
      title={title}
      navigation={<IconButton icon="menu" label={strings.action_open_menu} onClick={onOpenMenu} />}
      actions={
        <IconButton
          icon="psychology"
          label={strings.action_choose_model}
          onClick={onOpenModelPicker}
        />
      }
    />
  );
}
