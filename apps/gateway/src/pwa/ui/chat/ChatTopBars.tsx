/** @jsxImportSource hono/jsx/dom */
import { strings } from "../../strings";
import { BellaClawAvatar } from "../components/BellaClawAvatar";
import { IconButton } from "../components/Buttons";
import { TopBar } from "../components/TopBar";

// BellaClaw's bar: back, avatar, name and the stream dot. Transparent: it sits on the frosted header
export function BellaClawTopBar({
  isStreamOpen,
  onBack,
}: {
  isStreamOpen: boolean;
  onBack: () => void;
}) {
  return (
    <header class="top-bar with-navigation bellaclaw-top-bar">
      <IconButton icon="arrow_back" label={strings.action_back} onClick={onBack} />
      <BellaClawAvatar />
      <h1 class="top-bar-title">{strings.bellaclaw_name}</h1>
      {isStreamOpen && <span class="dot online" aria-hidden="true" />}
    </header>
  );
}

// A plain chat's bar: back, title and the model action
export function PlainChatTopBar({
  title,
  onBack,
  onOpenModelPicker,
}: {
  title: string;
  onBack: () => void;
  onOpenModelPicker: () => void;
}) {
  return (
    <TopBar
      title={title}
      navigation={<IconButton icon="arrow_back" label={strings.action_back} onClick={onBack} />}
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
