/** @jsxImportSource hono/jsx/dom */
import { strings } from "../../strings";
import { BellaClawAvatar } from "../components/BellaClawAvatar";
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
