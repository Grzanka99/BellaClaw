/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { type EEffort, EServiceTier } from "../../../model/Models";
import { strings } from "../../../strings";
import { TextButton } from "../../components/Buttons";
import { EFFORT_LABELS, MODEL_ROLE_LABELS, SERVICE_TIER_LABELS } from "../../components/Labels";
import { OptionDropdown } from "../../components/OptionDropdown";
import type { TRoleEditorState } from "./ModelsState";

export type TRoleEditorEvents = {
  onModel: (modelId: string) => void;
  onEffort: (effort: TOption<EEffort>) => void;
  onServiceTier: (serviceTier: EServiceTier) => void;
  onSave: () => void;
  onReset: () => void;
  onDismiss: () => void;
};

// a role's effort label; undefined is the model's own default
export function effortLabel(effort: TOption<EEffort>): string {
  if (effort === undefined) {
    return strings.effort_default;
  }

  return EFFORT_LABELS[effort];
}

// One role's model, effort (the model's own default or one it supports) and, for a model that
// supports one, service tier, with Reset to default and Save. A tap on the scrim dismisses it
export function RoleEditorSheet({
  state,
  events,
}: {
  state: TRoleEditorState;
  events: TRoleEditorEvents;
}) {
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
        class="sheet role-editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="role-title"
      >
        <span class="sheet-handle" />
        <h2 class="headline-small" id="role-title">
          {MODEL_ROLE_LABELS[state.role]}
        </h2>
        <OptionDropdown
          label={strings.label_model}
          options={state.models.map((model) => model.id)}
          selected={state.model}
          optionText={(id) => state.models.find((model) => model.id === id)?.name ?? id}
          onSelect={events.onModel}
        />
        <OptionDropdown
          label={strings.label_effort}
          options={state.efforts}
          selected={state.effort}
          optionText={effortLabel}
          onSelect={events.onEffort}
        />
        {state.showsServiceTier && (
          <OptionDropdown
            label={strings.label_service_tier}
            options={Object.values(EServiceTier)}
            selected={state.serviceTier}
            optionText={(tier) => SERVICE_TIER_LABELS[tier]}
            onSelect={events.onServiceTier}
          />
        )}
        <div class="sheet-actions">
          <TextButton text={strings.action_reset_default} onClick={events.onReset} />
          <button class="button filled" type="button" onClick={events.onSave}>
            {strings.action_save}
          </button>
        </div>
      </section>
    </div>
  );
}
