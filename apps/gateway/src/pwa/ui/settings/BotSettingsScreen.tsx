/** @jsxImportSource hono/jsx/dom */
import { useEffect, useRef, useState } from "hono/jsx/dom";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import { strings } from "../../strings";
import { accountErrorText } from "../components/AccountErrors";
import { OutlinedButton, Spinner, TextButton } from "../components/Buttons";
import { EFFORT_LABELS } from "../components/Labels";
import { LoadFailedContent, LoadingContent } from "../components/LoadState";
import { OptionDropdown } from "../components/OptionDropdown";
import { OutlinedTextField } from "../components/OutlinedTextField";
import { BackTopBar } from "../components/TopBar";
import { useBackCloses } from "../components/useBackCloses";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { BotIconGrid } from "./BotIconGrid";
import type { BotSettingsState, TBotSettingsUiState } from "./BotSettingsState";

// New bot, with Create in the bar, or a bot's settings, with Save in the bar and Delete at the
// bottom. onOpenChat puts a chat in front of everything: the bot just created, or BellaClaw's once
// the bot is gone
export function BotSettingsScreen({
  state,
  onBack,
  onOpenChat,
}: {
  state: BotSettingsState;
  onBack: () => void;
  onOpenChat: (chatId: string) => void;
}) {
  const ui = useStateValue(state.uiState);
  const screen = useRef<HTMLDivElement>(null);
  useFitViewport(screen);

  // acts once the edits are stored or the bot is created, and acknowledges it in the same step
  useEffect(() => {
    const created = ui.createdChatId;

    if (created !== undefined) {
      onOpenChat(created);
      state.onDoneHandled();
    } else if (ui.isSaved) {
      onBack();
      state.onDoneHandled();
    }
  }, [ui.isSaved, ui.createdChatId]);

  useEffect(() => {
    if (ui.isMissing) {
      onOpenChat(BELLACLAW_CHAT_ID);
    }
  }, [ui.isMissing]);

  let title = ui.title;
  let actionText = strings.action_save;

  if (ui.isNew) {
    title = strings.action_new_bot;
    actionText = strings.action_create;
  }

  let action = <TextButton text={actionText} enabled={ui.canSave} onClick={() => state.save()} />;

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
  } else if (!ui.isLoading && !ui.isMissing) {
    content = <BotFields state={state} ui={ui} />;
  }

  return (
    <div ref={screen} class="screen fits-viewport">
      <BackTopBar title={title} onBack={onBack} actions={action} />
      {content}
    </div>
  );
}

function BotFields({ state, ui }: { state: BotSettingsState; ui: TBotSettingsUiState }) {
  const enabled = ui.isEditable;
  const draft = ui.draft;
  const [isDeleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  useBackCloses(isDeleteConfirmOpen, () => setDeleteConfirmOpen(false));

  return (
    <>
      <div class="screen-content bot-settings">
        {ui.saveError !== undefined && (
          <p class="body-medium error-text">{accountErrorText(ui.saveError)}</p>
        )}
        <OutlinedTextField
          label={strings.label_name}
          value={draft.name}
          onValueChange={(text) => state.onNameChange(text)}
          enabled={enabled}
        />
        <BotIconGrid
          selected={draft.icon}
          position={ui.position}
          enabled={enabled}
          onSelect={(icon) => state.onIconChange(icon)}
        />
        {/* a stored bot's model the provider no longer lists still shows, by its id */}
        <OptionDropdown
          label={strings.label_model}
          options={ui.models.map((model) => model.id)}
          selected={draft.model}
          optionText={(id) => ui.models.find((model) => model.id === id)?.name ?? id}
          onSelect={(id) => state.onModelChange(id)}
          enabled={enabled}
        />
        <OptionDropdown
          label={strings.label_effort}
          options={ui.efforts}
          selected={draft.effort}
          optionText={(effort) => EFFORT_LABELS[effort]}
          onSelect={(effort) => state.onEffortChange(effort)}
          enabled={enabled}
        />
        <OutlinedTextField
          label={strings.bot_instructions_label}
          value={draft.instructions}
          onValueChange={(text) => state.onInstructionsChange(text)}
          enabled={enabled}
          minLines={5}
          placeholder={strings.bot_instructions_placeholder}
        />
        <OutlinedTextField
          label={strings.bot_description_label}
          value={draft.description}
          onValueChange={(text) => state.onDescriptionChange(text)}
          enabled={enabled}
          supporting={strings.bot_description_help}
        />
        {!ui.isNew && (
          <div class="bot-delete">
            <OutlinedButton
              text={strings.bot_delete}
              enabled={enabled}
              onClick={() => setDeleteConfirmOpen(true)}
            />
          </div>
        )}
      </div>
      {isDeleteConfirmOpen && (
        <div class="dialog-scrim">
          <button
            class="sheet-dismiss"
            type="button"
            tabIndex={-1}
            aria-label={strings.action_close}
            onClick={() => setDeleteConfirmOpen(false)}
          />
          <section
            class="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bot-delete-title"
          >
            <h2 class="headline-small" id="bot-delete-title">
              {strings.list_delete_title(ui.title)}
            </h2>
            <p class="body-medium muted">{strings.bot_delete_text}</p>
            <div class="dialog-actions">
              <TextButton
                text={strings.action_cancel}
                onClick={() => setDeleteConfirmOpen(false)}
              />
              <TextButton
                text={strings.bot_delete}
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  void state.delete();
                }}
              />
            </div>
          </section>
        </div>
      )}
    </>
  );
}
