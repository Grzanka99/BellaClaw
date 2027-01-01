/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useEffect, useRef, useState } from "hono/jsx/dom";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import { strings } from "../../strings";
import { accountErrorText } from "../components/AccountErrors";
import { BotAvatar } from "../components/BotAvatar";
import { OutlinedButton, Spinner, TextButton } from "../components/Buttons";
import { InnerScreenHead } from "../components/InnerScreenHead";
import { EFFORT_LABELS } from "../components/Labels";
import { LoadFailedContent, LoadingContent } from "../components/LoadState";
import { OptionList } from "../components/OptionList";
import { SegmentedChoice } from "../components/SegmentedChoice";
import { UnfoldingRow } from "../components/UnfoldingRow";
import { useBackCloses } from "../components/useBackCloses";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { BotIconGrid } from "./BotIconGrid";
import type { BotSettingsState, TBotSettingsUiState } from "./BotSettingsState";

// a name this long takes the smaller size, so it stays on one line
const LONG_NAME = 15;

// New bot, or a bot's settings: its shape large, the name under it, the icons, instructions,
// description and the model row that unfolds; Create bot or Save fixed at the bottom, above the
// keyboard. A stored bot also has Delete. onOpenChat puts a chat in front of everything: the bot
// just created, or BellaClaw's once the bot is gone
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

  let content = <LoadingContent />;

  if (ui.loadError !== undefined) {
    content = <LoadFailedContent error={ui.loadError} onRetry={() => state.retry()} />;
  } else if (!ui.isLoading && !ui.isMissing) {
    content = (
      <>
        <BotFields state={state} ui={ui} />
        <MainButton state={state} ui={ui} />
      </>
    );
  }

  return (
    <div ref={screen} class="screen fits-viewport">
      <InnerScreenHead onBack={onBack} />
      {content}
    </div>
  );
}

function BotFields({ state, ui }: { state: BotSettingsState; ui: TBotSettingsUiState }) {
  const enabled = ui.isEditable;
  const draft = ui.draft;
  const [isDeleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isModelOpen, setModelOpen] = useState(false);
  useBackCloses(isDeleteConfirmOpen, () => setDeleteConfirmOpen(false));
  // a stored bot's model the provider no longer lists still shows, by its id
  const modelName = ui.models.find((model) => model.id === draft.model)?.name ?? draft.model;
  let nameClasses = "bot-name loud";

  if (draft.name.trim().length > LONG_NAME) {
    nameClasses += " long";
  }

  return (
    <>
      <div class="screen-content bot-settings">
        <div class="bot-stage">
          <BotAvatar icon={draft.icon} />
          <input
            class={nameClasses}
            value={draft.name}
            placeholder={strings.label_name}
            aria-label={strings.label_name}
            disabled={!enabled}
            onInput={(event: Event) => {
              if (event.currentTarget instanceof HTMLInputElement) {
                state.onNameChange(event.currentTarget.value);
              }
            }}
          />
        </div>
        <div class="bot-groups">
          <BotIconGrid
            selected={draft.icon}
            enabled={enabled}
            onSelect={(icon) => state.onIconChange(icon)}
          />
          <div class="grouped-rows">
            <FieldBox
              label={strings.bot_instructions_label}
              value={draft.instructions}
              onValueChange={(text) => state.onInstructionsChange(text)}
              enabled={enabled}
              placeholder={strings.bot_instructions_placeholder}
              rows={3}
            />
            <FieldBox
              label={strings.bot_description_label}
              value={draft.description}
              onValueChange={(text) => state.onDescriptionChange(text)}
              enabled={enabled}
              placeholder={strings.bot_description_help}
              rows={1}
            />
            <UnfoldingRow
              title={strings.label_model}
              value={strings.model_and_effort(modelName, EFFORT_LABELS[draft.effort])}
              expanded={isModelOpen}
              onExpandedChange={setModelOpen}
            >
              <div class="model-options">
                <OptionList
                  options={ui.models.map((model) => model.id)}
                  selected={draft.model}
                  label={(id) => ui.models.find((model) => model.id === id)?.name ?? id}
                  onSelect={(id) => state.onModelChange(id)}
                  name={strings.label_model}
                  enabled={enabled}
                />
              </div>
              {ui.efforts.length > 0 && (
                <SegmentedChoice
                  options={ui.efforts}
                  selected={draft.effort}
                  label={(effort) => EFFORT_LABELS[effort]}
                  onSelect={(effort) => state.onEffortChange(effort)}
                  name={strings.label_effort}
                  enabled={enabled}
                />
              )}
            </UnfoldingRow>
          </div>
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

// a text field in a group's row, with its label above it and the placeholder while it is empty
function FieldBox({
  label,
  value,
  onValueChange,
  enabled,
  placeholder,
  rows,
}: {
  label: string;
  value: string;
  onValueChange: (text: string) => void;
  enabled: boolean;
  placeholder: string;
  rows: number;
}) {
  return (
    <label class="grouped-row field-box">
      <span class="field-box-label">{label}</span>
      <textarea
        rows={rows}
        value={value}
        placeholder={placeholder}
        disabled={!enabled}
        onInput={(event: Event) => {
          if (event.currentTarget instanceof HTMLTextAreaElement) {
            onValueChange(event.currentTarget.value);
          }
        }}
      />
    </label>
  );
}

// Create bot or Save over a fade of the screen's colour, with why the last try was refused above it
function MainButton({ state, ui }: { state: BotSettingsState; ui: TBotSettingsUiState }) {
  let label: Child = strings.action_save;

  if (ui.isSaving) {
    label = <Spinner />;
  } else if (ui.isNew) {
    label = strings.bot_create;
  }

  let errorClasses = "bot-save-error";

  if (ui.saveError !== undefined) {
    errorClasses += " shown";
  }

  return (
    <div class="bot-cta">
      <div class={errorClasses} aria-live="polite">
        <div>
          {ui.saveError !== undefined && (
            <p class="body-medium error-text">{accountErrorText(ui.saveError)}</p>
          )}
        </div>
      </div>
      <button
        class="bot-main-button emph"
        type="button"
        disabled={!ui.canSave}
        onClick={() => void state.save()}
      >
        {label}
      </button>
    </div>
  );
}
