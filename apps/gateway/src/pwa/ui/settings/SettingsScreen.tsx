/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { EPushState } from "../../model/Push";
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";
import { accountErrorText } from "../components/AccountErrors";
import { Spinner } from "../components/Buttons";
import { Icon } from "../components/Icon";
import { THEME_MODE_LABELS } from "../components/Labels";
import { Divider, ListItem, SectionHeader, SettingsRow } from "../components/ListItem";
import { BackTopBar } from "../components/TopBar";
import { useBackCloses } from "../components/useBackCloses";
import { useStateValue } from "../components/useStateValue";
import { AddToHomeScreenSheet } from "../home/AddToHomeScreenSheet";
import type { SettingsState, TSettingsUiState } from "./SettingsState";

// the Notifications row's subtitle for each state
const NOTIFICATIONS_SUMMARIES: Record<EPushState, string> = {
  [EPushState.On]: webStrings.notifications_on,
  [EPushState.Off]: webStrings.notifications_off,
  [EPushState.Blocked]: webStrings.notifications_blocked,
  [EPushState.HomeScreen]: webStrings.notifications_home_screen,
  [EPushState.Unavailable]: webStrings.notifications_unavailable,
};

type TSettingsScreenProps = {
  state: SettingsState;
  onBack: () => void;
  onOpenTheme: () => void;
  onOpenModels: () => void;
  onOpenPersonality: () => void;
};

// The models and the personality, the theme and notifications rows and the account. On iPhone
// outside the Home Screen, the Notifications row opens the Add to Home Screen steps
export function SettingsScreen({
  state,
  onBack,
  onOpenTheme,
  onOpenModels,
  onOpenPersonality,
}: TSettingsScreenProps) {
  const ui = useStateValue(state.uiState);

  useBackCloses(ui.isHomeScreenSheetShown, () => state.closeHomeScreenSheet());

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

  let notificationsSummary: Child = NOTIFICATIONS_SUMMARIES[ui.notifications];

  if (ui.notifications === EPushState.Off && ui.notificationsError !== undefined) {
    notificationsSummary = (
      <span class="error-text">{accountErrorText(ui.notificationsError)}</span>
    );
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
        <SettingsRow
          icon="notifications"
          title={strings.notifications_title}
          subtitle={notificationsSummary}
          onClick={() => state.onNotifications()}
        />
        <Divider inset />
        <AccountSection ui={ui} onSignOut={() => state.signOut()} />
      </div>
      {ui.isHomeScreenSheetShown && (
        <AddToHomeScreenSheet
          onNotNow={() => state.closeHomeScreenSheet()}
          onGotIt={() => state.closeHomeScreenSheet()}
        />
      )}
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
