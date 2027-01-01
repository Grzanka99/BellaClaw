/** @jsxImportSource hono/jsx/dom */
import { useEffect, useRef } from "hono/jsx/dom";
import { strings } from "../../../strings";
import { accountErrorText } from "../../components/AccountErrors";
import { Spinner, TextButton } from "../../components/Buttons";
import { GroupedRow, GroupedRows } from "../../components/GroupedRows";
import { InnerScreenHead, InnerScreenTitle } from "../../components/InnerScreenHead";
import { SectionHeader } from "../../components/ListItem";
import { LoadFailedContent, LoadingContent } from "../../components/LoadState";
import { OutlinedTextField } from "../../components/OutlinedTextField";
import { ToggleSwitch } from "../../components/ToggleSwitch";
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
      <InnerScreenHead onBack={onBack} actions={action} />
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
      <InnerScreenTitle text={strings.personality_title} />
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
      <SectionHeader text={strings.home_chats} />
      <div class="personality-field">
        <GroupedRows>
          <GroupedRow
            title={strings.personality_use_in_chats}
            supporting={useInChatsText}
            trailing={
              <ToggleSwitch
                checked={ui.useInChats}
                onCheckedChange={(checked) => state.onUseInChatsChange(checked)}
                enabled={enabled}
              />
            }
            labelsControl
          />
        </GroupedRows>
      </div>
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
