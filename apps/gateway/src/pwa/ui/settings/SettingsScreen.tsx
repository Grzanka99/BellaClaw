/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { strings } from "../../strings";
import { accountErrorText } from "../components/AccountErrors";
import { Spinner } from "../components/Buttons";
import { Icon } from "../components/Icon";
import { THEME_MODE_LABELS } from "../components/Labels";
import { Divider, ListItem, SectionHeader, SettingsRow } from "../components/ListItem";
import { BackTopBar } from "../components/TopBar";
import { useStateValue } from "../components/useStateValue";
import type { SettingsState, TSettingsUiState } from "./SettingsState";

type TSettingsScreenProps = {
  state: SettingsState;
  onBack: () => void;
  onOpenTheme: () => void;
  onOpenModels: () => void;
  onOpenPersonality: () => void;
};

// The models and the personality, the theme row and the account
export function SettingsScreen({
  state,
  onBack,
  onOpenTheme,
  onOpenModels,
  onOpenPersonality,
}: TSettingsScreenProps) {
  const ui = useStateValue(state.uiState);
  let modelsSummary = strings.settings_loading;

  if (ui.models.kind === "failed") {
    modelsSummary = accountErrorText(ui.models.error);
  } else if (ui.models.kind === "loaded") {
    modelsSummary = strings.models_summary(ui.models.value.provider, ui.models.value.mainModel);
  }

  let personalitySummary = strings.settings_loading;

  if (ui.personalityInChats.kind === "failed") {
    personalitySummary = accountErrorText(ui.personalityInChats.error);
  } else if (ui.personalityInChats.kind === "loaded") {
    personalitySummary = strings.personality_summary_separate;

    if (ui.personalityInChats.value) {
      personalitySummary = strings.personality_summary_shared;
    }
  }

  return (
    <div class="screen">
      <BackTopBar title={strings.settings_title} onBack={onBack} />
      <div class="screen-content">
        <SectionHeader text={strings.bellaclaw_name} />
        <SettingsRow
          icon="psychology"
          title={strings.models_title}
          subtitle={modelsSummary}
          onClick={onOpenModels}
        />
        <SettingsRow
          icon="face"
          title={strings.personality_title}
          subtitle={personalitySummary}
          onClick={onOpenPersonality}
        />
        <Divider inset />
        <SectionHeader text={strings.settings_app} />
        <SettingsRow
          icon="palette"
          title={strings.theme_title}
          subtitle={THEME_MODE_LABELS[ui.themeMode]}
          onClick={onOpenTheme}
        />
        <Divider inset />
        <AccountSection ui={ui} onSignOut={() => state.signOut()} />
      </div>
    </div>
  );
}

// The signed-in account and its server, and Sign out with its failure
function AccountSection({ ui, onSignOut }: { ui: TSettingsUiState; onSignOut: () => void }) {
  let summary = <>{strings.sign_out_summary}</>;

  if (ui.signOutError !== undefined) {
    summary = <span class="error-text">{accountErrorText(ui.signOutError)}</span>;
  }

  let trailing: TOption<Child>;

  if (ui.isSigningOut) {
    trailing = <Spinner />;
  }

  return (
    <>
      <SectionHeader text={strings.account_title} />
      <ListItem
        headline={ui.username}
        supporting={ui.serverUrl}
        leading={<Icon name="account_circle" />}
      />
      <ListItem
        headline={strings.sign_out}
        supporting={summary}
        leading={<Icon name="logout" />}
        trailing={trailing}
        enabled={!ui.isSigningOut}
        onClick={onSignOut}
      />
    </>
  );
}
