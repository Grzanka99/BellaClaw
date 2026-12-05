/** @jsxImportSource hono/jsx/dom */
import { useEffect, useRef } from "hono/jsx/dom";
import { strings } from "../../../strings";
import { accountErrorText } from "../../components/AccountErrors";
import { Spinner, TextButton } from "../../components/Buttons";
import { Divider, SectionHeader } from "../../components/ListItem";
import { LoadFailedContent, LoadingContent } from "../../components/LoadState";
import { OutlinedTextField } from "../../components/OutlinedTextField";
import { BackTopBar } from "../../components/TopBar";
import { useFitViewport } from "../../components/useFitViewport";
import { useStateValue } from "../../components/useStateValue";
import type { PersonalityState, TPersonalityUiState } from "./PersonalityState";

export function PersonalityScreen({
  state,
  onBack,
}: {
  state: PersonalityState;
  onBack: () => void;
}) {
  const ui = useStateValue(state.uiState);
  const screen = useRef<HTMLDivElement>(null);
  useFitViewport(screen);

  // goes back once the edits are stored, and acknowledges it in the same step
  useEffect(() => {
    if (ui.isSaved) {
      onBack();
      state.onSaveHandled();
    }
  }, [ui.isSaved]);

  let action = (
    <TextButton text={strings.action_save} enabled={ui.canSave} onClick={() => state.save()} />
  );

  if (ui.isSaving) {
    action = (
      <span class="top-bar-progress">
        <Spinner />
      </span>
    );
  }

  let content = <LoadingContent />;

  if (ui.loadError !== undefined) {
    content = <LoadFailedContent error={ui.loadError} onRetry={() => state.retry()} />;
  } else if (!ui.isLoading) {
    content = <PersonalityFields state={state} ui={ui} />;
  }

  return (
    <div ref={screen} class="screen fits-viewport">
      <BackTopBar title={strings.personality_title} onBack={onBack} actions={action} />
      {content}
    </div>
  );
}

function PersonalityFields({ state, ui }: { state: PersonalityState; ui: TPersonalityUiState }) {
  const enabled = !ui.isSaving && !ui.isSaved;
  let useInChatsText = strings.personality_use_in_chats_off;
  let chatsHelp = strings.personality_chats_help_off;

  if (ui.useInChats) {
    useInChatsText = strings.personality_use_in_chats_on;
    chatsHelp = strings.personality_chats_help_on;
  }

  return (
    <div class="screen-content personality">
      {ui.saveError !== undefined && (
        <p class="body-medium error-text change-status">{accountErrorText(ui.saveError)}</p>
      )}
      <SectionHeader text={strings.bellaclaw_name} />
      <div class="personality-field">
        <OutlinedTextField
          label={strings.personality_bellaclaw_label}
          value={ui.bellaClaw}
          onValueChange={(text) => state.onBellaClawChange(text)}
          enabled={enabled}
          minLines={4}
        />
      </div>
      <Divider inset />
      <SectionHeader text={strings.home_chats} />
      <label class="list-item clickable switch-row">
        <span class="list-item-text">
          <span class="list-item-headline">{strings.personality_use_in_chats}</span>
          <span class="list-item-supporting">{useInChatsText}</span>
        </span>
        <input
          class="switch"
          type="checkbox"
          role="switch"
          checked={ui.useInChats}
          aria-checked={String(ui.useInChats)}
          disabled={!enabled}
          onChange={(event: Event) => {
            if (event.currentTarget instanceof HTMLInputElement) {
              state.onUseInChatsChange(event.currentTarget.checked);
            }
          }}
        />
      </label>
      <div class="personality-field">
        <OutlinedTextField
          label={strings.personality_chats_label}
          value={ui.chats}
          onValueChange={(text) => state.onChatsChange(text)}
          enabled={enabled}
          minLines={3}
          placeholder={strings.personality_chats_placeholder}
          supporting={chatsHelp}
        />
      </div>
    </div>
  );
}
