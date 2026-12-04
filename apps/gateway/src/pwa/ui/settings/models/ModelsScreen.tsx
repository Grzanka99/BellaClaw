/** @jsxImportSource hono/jsx/dom */
import { EServiceTier } from "../../../model/Models";
import { strings } from "../../../strings";
import { accountErrorText } from "../../components/AccountErrors";
import { MODEL_ROLE_LABELS, SERVICE_TIER_LABELS } from "../../components/Labels";
import { SectionHeader, SettingsRow } from "../../components/ListItem";
import { LoadFailedContent, LoadingContent } from "../../components/LoadState";
import { OptionDropdown } from "../../components/OptionDropdown";
import { BackTopBar } from "../../components/TopBar";
import { useBackCloses } from "../../components/useBackCloses";
import { useStateValue } from "../../components/useStateValue";
import type { ModelsState, TModelsUiState } from "./ModelsState";
import { effortLabel, RoleEditorSheet } from "./RoleEditorSheet";

export function ModelsScreen({ state, onBack }: { state: ModelsState; onBack: () => void }) {
  const ui = useStateValue(state.uiState);
  let content = <LoadingContent />;
  useBackCloses(ui.editor !== undefined, () => state.dismissEditor());

  if (ui.loadError !== undefined) {
    content = <LoadFailedContent error={ui.loadError} onRetry={() => state.retry()} />;
  } else if (!ui.isLoading) {
    content = (
      <div class="screen-content">
        <ChangeStatus ui={ui} />
        <div class="models-provider">
          <OptionDropdown
            label={strings.label_provider}
            options={ui.providers}
            selected={ui.providerId}
            optionText={(provider) => provider}
            onSelect={(provider) => state.selectProvider(provider)}
            enabled={!ui.isChanging}
          />
        </div>
        <SectionHeader text={strings.models_roles} />
        {ui.roles.map((row) => {
          const effort = effortLabel(row.effort);
          // the default tier is left out, as most models take none
          let subtitle = strings.model_and_effort(row.model, effort);

          if (row.serviceTier !== EServiceTier.Default) {
            subtitle = strings.model_effort_and_tier(
              row.model,
              effort,
              SERVICE_TIER_LABELS[row.serviceTier],
            );
          }

          return (
            <SettingsRow
              key={row.role}
              title={MODEL_ROLE_LABELS[row.role]}
              subtitle={subtitle}
              onClick={() => state.openRole(row.role)}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div class="screen">
      <BackTopBar title={strings.models_title} onBack={onBack} />
      {content}
      {ui.editor !== undefined && (
        <RoleEditorSheet
          state={ui.editor}
          events={{
            onModel: (modelId) => state.onEditorModel(modelId),
            onEffort: (effort) => state.onEditorEffort(effort),
            onServiceTier: (serviceTier) => state.onEditorServiceTier(serviceTier),
            onSave: () => state.saveRole(),
            onReset: () => state.resetRole(),
            onDismiss: () => state.dismissEditor(),
          }}
        />
      )}
    </div>
  );
}

// a change the server is verifying, or why it refused the last one
function ChangeStatus({ ui }: { ui: TModelsUiState }) {
  if (ui.isChanging) {
    return (
      <>
        <div class="linear-progress" role="progressbar" aria-busy="true">
          <span />
        </div>
        <p class="body-medium muted change-status">{strings.models_verifying}</p>
      </>
    );
  }

  if (ui.changeError !== undefined) {
    return <p class="body-medium error-text change-status">{accountErrorText(ui.changeError)}</p>;
  }

  return null;
}
