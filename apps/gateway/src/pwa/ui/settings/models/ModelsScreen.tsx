/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useState } from "hono/jsx/dom";
import { type EEffort, type EModelRole, EServiceTier, type TAiModel } from "../../../model/Models";
import { strings } from "../../../strings";
import { accountErrorText } from "../../components/AccountErrors";
import { GroupedRows } from "../../components/GroupedRows";
import { InnerScreenHead, InnerScreenTitle } from "../../components/InnerScreenHead";
import { EFFORT_LABELS, MODEL_ROLE_LABELS, SERVICE_TIER_LABELS } from "../../components/Labels";
import { LoadFailedContent, LoadingContent } from "../../components/LoadState";
import { OptionList } from "../../components/OptionList";
import { SegmentedChoice } from "../../components/SegmentedChoice";
import { TonalButton } from "../../components/TonalButton";
import { UnfoldingRow } from "../../components/UnfoldingRow";
import { useStateValue } from "../../components/useStateValue";
import type { ModelsState, TModelsUiState, TRoleRow } from "./ModelsState";

// a role's effort label; undefined is the model's own default
export function effortLabel(effort: TOption<EEffort>): string {
  if (effort === undefined) {
    return strings.effort_default;
  }

  return EFFORT_LABELS[effort];
}

// The provider as a segmented choice, then a row per role that unfolds in place to choose its
// model, effort and tier
export function ModelsScreen({ state, onBack }: { state: ModelsState; onBack: () => void }) {
  const ui = useStateValue(state.uiState);
  const [open, setOpen] = useState<EModelRole[]>([]);
  let content = <LoadingContent />;

  if (ui.loadError !== undefined) {
    content = <LoadFailedContent error={ui.loadError} onRetry={() => state.retry()} />;
  } else if (!ui.isLoading) {
    content = (
      <div class="screen-content models">
        <InnerScreenTitle text={strings.models_title} />
        <div class="models-groups">
          <div class="models-provider">
            <SegmentedChoice
              options={ui.providers}
              selected={ui.providerId}
              label={(provider) => provider}
              onSelect={(provider) => state.selectProvider(provider)}
              name={strings.label_provider}
              enabled={!ui.isChanging}
            />
          </div>
          <ChangeStatus ui={ui} />
          <GroupedRows>
            {ui.roles.map((row) => (
              <RoleRow
                key={row.role}
                row={row}
                models={ui.models}
                enabled={!ui.isChanging}
                expanded={open.includes(row.role)}
                onExpandedChange={(expanded) => {
                  if (expanded) {
                    setOpen([...open, row.role]);
                  } else {
                    setOpen(open.filter((it) => it !== row.role));
                  }
                }}
                state={state}
              />
            ))}
          </GroupedRows>
        </div>
      </div>
    );
  }

  return (
    <div class="screen">
      <InnerScreenHead onBack={onBack} />
      {content}
    </div>
  );
}

function RoleRow({
  row,
  models,
  enabled,
  expanded,
  onExpandedChange,
  state,
}: {
  row: TRoleRow;
  models: TAiModel[];
  enabled: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  state: ModelsState;
}) {
  const effort = effortLabel(row.effort);
  // the default tier is left out, as most models take none
  let value = strings.model_and_effort(row.modelName, effort);

  if (row.serviceTier !== EServiceTier.Default) {
    value = strings.model_effort_and_tier(
      row.modelName,
      effort,
      SERVICE_TIER_LABELS[row.serviceTier],
    );
  }

  return (
    <UnfoldingRow
      title={MODEL_ROLE_LABELS[row.role]}
      value={value}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
    >
      {/* a model the provider no longer lists is picked nowhere; the row's value still names it */}
      <div class="model-options">
        <OptionList
          options={models.map((model) => model.id)}
          selected={row.model}
          label={(id) => models.find((model) => model.id === id)?.name ?? id}
          onSelect={(id) => state.selectModel(row.role, id)}
          name={strings.label_model}
          enabled={enabled}
        />
      </div>
      <SegmentedChoice
        options={row.efforts}
        selected={row.effort}
        label={effortLabel}
        onSelect={(it) => state.selectEffort(row.role, it)}
        name={strings.label_effort}
        enabled={enabled}
      />
      {row.showsServiceTier && (
        <SegmentedChoice
          options={Object.values(EServiceTier)}
          selected={row.serviceTier}
          label={(tier) => SERVICE_TIER_LABELS[tier]}
          onSelect={(tier) => state.selectServiceTier(row.role, tier)}
          name={strings.label_service_tier}
          enabled={enabled}
        />
      )}
      <div class="role-reset">
        <TonalButton
          text={strings.action_reset_default}
          enabled={enabled}
          onClick={() => state.resetRole(row.role)}
        />
      </div>
    </UnfoldingRow>
  );
}

// a change the server is verifying, or why it refused the last one; the roles under it slide as it
// comes and goes
function ChangeStatus({ ui }: { ui: TModelsUiState }) {
  let classes = "change-status";
  let status = <></>;

  if (ui.isChanging) {
    classes += " shown";
    status = (
      <>
        <div class="linear-progress" role="progressbar" aria-busy="true">
          <span />
        </div>
        <p class="body-medium muted">{strings.models_verifying}</p>
      </>
    );
  } else if (ui.changeError !== undefined) {
    classes += " shown";
    status = <p class="body-medium error-text">{accountErrorText(ui.changeError)}</p>;
  }

  return (
    <div class={classes} aria-live="polite">
      <div>
        <div class="change-status-content">{status}</div>
      </div>
    </div>
  );
}
