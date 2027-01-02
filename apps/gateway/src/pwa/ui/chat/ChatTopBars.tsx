/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import type { EBotIcon } from "../../model/Chat";
import { strings } from "../../strings";
import { BellaClawAvatar, BotAvatar } from "../components/BotAvatar";
import { IconButton } from "../components/Buttons";
import { ModelLine, type TModelPickerState } from "./ModelPicker";

// BellaClaw's bar: the menu button, her gem, her name and the stream dot. Transparent: it sits on
// the header's glass
export function BellaClawTopBar({
  isStreamOpen,
  onOpenMenu,
}: {
  isStreamOpen: boolean;
  onOpenMenu: () => void;
}) {
  return (
    <BarRow onOpenMenu={onOpenMenu}>
      <BellaClawAvatar />
      <h1 class="chat-bar-name emph">{strings.bellaclaw_name}</h1>
      <StreamDot isStreamOpen={isStreamOpen} />
    </BarRow>
  );
}

// A bot's bar, as BellaClaw's with the bot's avatar (its icon's shape and accent) and name; a tap
// on them opens its settings
export function BotTopBar({
  name,
  icon,
  isStreamOpen,
  onOpenMenu,
  onOpenSettings,
}: {
  name: string;
  icon: EBotIcon;
  isStreamOpen: boolean;
  onOpenMenu: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <BarRow onOpenMenu={onOpenMenu}>
      <button
        class="chat-bar-bot"
        type="button"
        aria-label={`${name}, ${strings.action_bot_settings}`}
        onClick={onOpenSettings}
      >
        <BotAvatar icon={icon} />
        <h1 class="chat-bar-name emph">{name}</h1>
      </button>
      <StreamDot isStreamOpen={isStreamOpen} />
    </BarRow>
  );
}

// A plain chat's bar: the menu button, the title and under it the model line, which opens and
// closes the model picker in place
export function PlainChatTopBar({
  title,
  picker,
  isPickerOpen,
  onOpenMenu,
  onToggleModelPicker,
}: {
  title: string;
  picker: TOption<TModelPickerState>;
  isPickerOpen: boolean;
  onOpenMenu: () => void;
  onToggleModelPicker: () => void;
}) {
  return (
    <BarRow onOpenMenu={onOpenMenu}>
      <div class="chat-bar-title">
        <h1 class="chat-bar-name emph">{title}</h1>
        {picker !== undefined && (
          <ModelLine picker={picker} isOpen={isPickerOpen} onToggle={onToggleModelPicker} />
        )}
      </div>
    </BarRow>
  );
}

// the bar's row: 64 px under the status bar, the menu button first
function BarRow({ onOpenMenu, children }: { onOpenMenu: () => void; children: Child }) {
  return (
    <header class="chat-bar">
      <IconButton icon="menu" label={strings.action_open_menu} onClick={onOpenMenu} />
      {children}
    </header>
  );
}

// green while the stream is open, ringed so it reads on any wallpaper
function StreamDot({ isStreamOpen }: { isStreamOpen: boolean }) {
  if (!isStreamOpen) {
    return null;
  }

  return <span class="stream-dot" aria-hidden="true" />;
}
