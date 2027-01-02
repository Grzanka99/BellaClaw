/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { EEffort, TChatProvider, TModelChoice } from "../../model/Models";
import type { TLoadable } from "../../model/Settings";
import { strings } from "../../strings";
import { EffortSelector } from "../components/EffortSelector";
import { LoadFailedContent, LoadingContent } from "../components/LoadState";
import { OptionDropdown } from "../components/OptionDropdown";

// The picker's providers usable now, of the last list read while it is read again, and its unsaved
// selection, one of their usable models at an effort it supports (undefined while the list is not
// loaded or none is usable); efforts: the ones the selected model supports. Done stores it on the
// chat
export type TModelPickerState = {
  providers: TLoadable<TChatProvider[]>;
  selection: TOption<TModelChoice>;
  efforts: EEffort[];
};

export type TModelPickerEvents = {
  onModel: (providerId: string, model: string) => void;
  onEffort: (effort: EEffort) => void;
  onRetry: () => void;
  onDone: () => void;
  onDismiss: () => void;
};

// "Model for this chat": a select of the providers usable now, opening on the picked model's
// provider, and that provider's models by name, or a line saying none is connected; the picked
// model's efforts; Done. Loading, or the error with Retry, until a list is held. Only the models
// scroll, opening on the picked model; the efforts and Done stay at the bottom. A tap on the scrim
// dismisses it
export function ModelPickerSheet({
  state,
  events,
}: {
  state: TModelPickerState;
  events: TModelPickerEvents;
}) {
  let content = <LoadingContent />;

  if (state.providers.kind === "failed") {
    content = <LoadFailedContent error={state.providers.error} onRetry={events.onRetry} />;
  } else if (state.providers.kind === "loaded") {
    content = (
      <ModelPickerContent providers={state.providers.value} state={state} events={events} />
    );
  }

  return (
    <div class="sheet-scrim">
      <button
        class="sheet-dismiss"
        type="button"
        tabIndex={-1}
        aria-label={strings.action_close}
        onClick={events.onDismiss}
      />
      <section
        class="sheet model-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="picker-title"
      >
        <span class="sheet-handle" />
        <h2 class="headline-small" id="picker-title">
          {strings.picker_title}
        </h2>
        {content}
      </section>
    </div>
  );
}

function ModelPickerContent({
  providers,
  state,
  events,
}: {
  providers: TChatProvider[];
  state: TModelPickerState;
  events: TModelPickerEvents;
}) {
  // which provider's models show: the one chosen here, else the picked model's, else the first.
  // Choosing one picks no model
  const [chosenId, setChosenId] = useState<TOption<string>>(undefined);
  const shownId = chosenId ?? state.selection?.providerId;
  const provider = providers.find((candidate) => candidate.id === shownId) ?? providers[0];
  const selection = state.selection;

  return (
    <>
      {provider === undefined && <p class="body-medium muted">{strings.picker_no_provider}</p>}
      {provider !== undefined && (
        <>
          <OptionDropdown
            label={strings.label_provider}
            options={providers}
            selected={provider}
            optionText={(option) => option.id}
            onSelect={(option) => setChosenId(option.id)}
          />
          <ProviderModels
            key={provider.id}
            provider={provider}
            selection={selection}
            onModel={events.onModel}
          />
        </>
      )}
      {selection !== undefined && (
        <>
          <span class="body-medium muted picker-effort-label">{strings.label_effort}</span>
          <EffortSelector
            efforts={state.efforts}
            selected={selection.effort}
            onSelect={events.onEffort}
          />
        </>
      )}
      <div class="sheet-actions picker-actions">
        <button class="button filled" type="button" onClick={events.onDone}>
          {strings.action_done}
        </button>
      </div>
    </>
  );
}

// the provider's models, opening on the picked model when it is one of them; only this list scrolls
function ProviderModels({
  provider,
  selection,
  onModel,
}: {
  provider: TChatProvider;
  selection: TOption<TModelChoice>;
  onModel: (providerId: string, model: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);

  // once, after the first layout: centre the picked row. Later lists and picks leave the scroll alone
  useLayoutEffect(() => {
    const element = list.current;
    const row = element?.querySelector("input:checked")?.closest("label");

    if (element === null || row === null || row === undefined) {
      return;
    }

    element.scrollTop = row.offsetTop + row.offsetHeight / 2 - element.clientHeight / 2;
  }, []);

  return (
    <div ref={list} class="picker-models" role="radiogroup" aria-label={strings.label_model}>
      {provider.models.map((model) => (
        <label key={model.id} class="list-item clickable picker-model">
          <input
            class="radio"
            type="radio"
            name="picker-model"
            checked={provider.id === selection?.providerId && model.id === selection.model}
            onChange={() => onModel(provider.id, model.id)}
          />
          <span class="body-large">{model.name}</span>
        </label>
      ))}
    </div>
  );
}
