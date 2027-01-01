/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { EEffort, TChatProvider, TModelChoice } from "../../model/Models";
import type { TLoadable } from "../../model/Settings";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { EFFORT_LABELS } from "../components/Labels";
import { LoadFailedContent, LoadingContent } from "../components/LoadState";
import { OptionList } from "../components/OptionList";
import { SegmentedChoice } from "../components/SegmentedChoice";

// The picker's providers usable now, of the last list read while it is read again, and the chat's
// model, the one its sends use, while one of their usable models offers it at its effort (undefined
// while the list is not loaded or the chat's model is not offered, so nothing shows as picked);
// efforts: the ones that model supports
export type TModelPickerState = {
  providers: TLoadable<TChatProvider[]>;
  selection: TOption<TModelChoice>;
  efforts: EEffort[];
};

export type TModelPickerEvents = {
  onModel: (providerId: string, model: string) => void;
  onEffort: (effort: EEffort) => void;
  onRetry: () => void;
};

// The model line under a plain chat's title: the chat's model and effort, or "Choose model" while
// the picker is open or no offered model is picked. A tap opens or closes the picker
export function ModelLine({
  picker,
  isOpen,
  onToggle,
}: {
  picker: TModelPickerState;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const selection = picker.selection;
  let model: TOption<string>;

  if (selection !== undefined && picker.providers.kind === "loaded") {
    model = picker.providers.value
      .find((provider) => provider.id === selection.providerId)
      ?.models.find((candidate) => candidate.id === selection.model)?.name;
  }

  let line = strings.picker_choose;

  if (!isOpen && selection !== undefined && model !== undefined) {
    line = strings.picker_line(model, EFFORT_LABELS[selection.effort]);
  }

  let classes = "model-line";

  if (isOpen) {
    classes += " open";
  }

  return (
    <button
      class={classes}
      type="button"
      aria-expanded={String(isOpen)}
      aria-label={`${strings.action_choose_model}, ${line}`}
      onClick={onToggle}
    >
      {/* keyed, so a new line fades in */}
      <span key={line} class="model-line-text">
        {line}
      </span>
      <Icon name="expand_more" />
    </button>
  );
}

// The picker that opens under a plain chat's bar: the providers usable now as a connected choice,
// opening on the chat's model's provider; that provider's models; the model's efforts. A tap
// applies at once. Loading, or the error with Retry, until a list is held; a line says when no
// provider is connected. Only the models scroll, opening on the picked one
export function ModelPickerPanel({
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
    content = <PickerContent providers={state.providers.value} state={state} events={events} />;
  }

  return <div class="model-picker">{content}</div>;
}

function PickerContent({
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

  if (provider === undefined) {
    return <p class="body-medium muted picker-none">{strings.picker_no_provider}</p>;
  }

  return (
    <>
      <SegmentedChoice
        options={providers}
        selected={provider}
        label={(option) => option.id}
        onSelect={(option) => setChosenId(option.id)}
        name={strings.label_provider}
      />
      <ProviderModels
        key={provider.id}
        provider={provider}
        selection={selection}
        onModel={events.onModel}
      />
      {selection !== undefined && state.efforts.length > 0 && (
        <SegmentedChoice
          options={state.efforts}
          selected={selection.effort}
          label={(effort) => EFFORT_LABELS[effort]}
          onSelect={events.onEffort}
          name={strings.label_effort}
        />
      )}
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
  let picked: TOption<TChatProvider["models"][number]>;

  if (provider.id === selection?.providerId) {
    picked = provider.models.find((model) => model.id === selection.model);
  }

  // once, after the first layout: centre the picked row. Later picks leave the scroll alone
  useLayoutEffect(() => {
    requestAnimationFrame(() => {
      const element = list.current;
      const row = element?.querySelector(".option.picked");

      if (element === null || !(row instanceof HTMLElement)) {
        return;
      }

      element.scrollTop = row.offsetTop + row.offsetHeight / 2 - element.clientHeight / 2;
    });
  }, []);

  return (
    <div ref={list} class="picker-models">
      <OptionList
        options={provider.models}
        selected={picked}
        label={(model) => model.name}
        onSelect={(model) => onModel(provider.id, model.id)}
        name={strings.label_model}
      />
    </div>
  );
}
