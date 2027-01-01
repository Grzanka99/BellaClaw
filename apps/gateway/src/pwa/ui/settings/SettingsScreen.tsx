/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { EPushState } from "../../model/Push";
import { EServerUpdateState, type TServer } from "../../model/Server";
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";
import { accountErrorText, pushErrorText } from "../components/AccountErrors";
import { Spinner } from "../components/Buttons";
import { Icon } from "../components/Icon";
import { THEME_MODE_LABELS } from "../components/Labels";
import { Divider, ListItem, SectionHeader, SettingsRow } from "../components/ListItem";
import { TonalButton } from "../components/TonalButton";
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
  onOpenMemories: () => void;
};

// The models, the personality and the memories, the theme and notifications rows, the account and, when the
// account may update it, the server. On iPhone outside the Home Screen, the Notifications row
// opens the Add to Home Screen steps
export function SettingsScreen({
  state,
  onBack,
  onOpenTheme,
  onOpenModels,
  onOpenPersonality,
  onOpenMemories,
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
    notificationsSummary = <span class="error-text">{pushErrorText(ui.notificationsError)}</span>;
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
        <SettingsRow
          icon="auto_awesome"
          title={strings.memories_title}
          subtitle={strings.memories_summary}
          onClick={onOpenMemories}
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
        {ui.server !== undefined && (
          <>
            <Divider inset />
            <ServerRow server={ui.server} onUpdate={() => state.updateServer()} />
          </>
        )}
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

// The server's commit, its update's latest step, and the Update button, off while a run runs
function ServerRow({ server, onUpdate }: { server: TServer; onUpdate: () => void }) {
  let supporting: TOption<Child>;

  if (server.update !== undefined) {
    supporting = server.update.text;

    if (server.update.state === EServerUpdateState.Failed) {
      supporting = <span class="error-text">{server.update.text}</span>;
    }
  }

  return (
    <ListItem
      headline={strings.server_version(server.commit)}
      supporting={supporting}
      leading={<Icon name="dns" />}
      trailing={
        <TonalButton
          text={strings.server_update}
          enabled={server.update?.state !== EServerUpdateState.Running}
          onClick={onUpdate}
        />
      }
    />
  );
}
