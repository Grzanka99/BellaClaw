/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { EPushState } from "../../model/Push";
import { EServerUpdateState, type TServer } from "../../model/Server";
import { EThemeMode } from "../../model/Settings";
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";
import { accountErrorText, pushErrorText } from "../components/AccountErrors";
import { Spinner } from "../components/Buttons";
import { GroupedRow, GroupedRows } from "../components/GroupedRows";
import { Icon } from "../components/Icon";
import { InnerScreenHead, InnerScreenTitle } from "../components/InnerScreenHead";
import { THEME_MODE_LABELS } from "../components/Labels";
import { SegmentedChoice } from "../components/SegmentedChoice";
import { TonalButton } from "../components/TonalButton";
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
  onOpenModels: () => void;
  onOpenPersonality: () => void;
  onOpenMemories: () => void;
};

const chevron = <Icon name="chevron_right" />;

// Groups of rows: BellaClaw's models, personality and memories; the theme, chosen in its row, and
// notifications; the server, when the account may update it; the account. On iPhone outside the
// Home Screen, the Notifications row opens the Add to Home Screen steps
export function SettingsScreen({
  state,
  onBack,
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
      <InnerScreenHead onBack={onBack} />
      <div class="screen-content settings">
        <InnerScreenTitle text={strings.settings_title} />
        <div class="settings-groups">
          <GroupedRows>
            <GroupedRow
              icon="psychology"
              title={strings.models_title}
              supporting={modelsSummary}
              trailing={chevron}
              onClick={onOpenModels}
            />
            <GroupedRow
              icon="face"
              title={strings.personality_title}
              supporting={personalitySummary}
              trailing={chevron}
              onClick={onOpenPersonality}
            />
            <GroupedRow
              icon="hub"
              title={strings.memories_title}
              supporting={strings.memories_summary}
              trailing={chevron}
              onClick={onOpenMemories}
            />
          </GroupedRows>
          <GroupedRows>
            <GroupedRow
              icon="palette"
              title={strings.theme_title}
              below={
                <SegmentedChoice
                  options={Object.values(EThemeMode)}
                  selected={ui.themeMode}
                  label={(mode) => THEME_MODE_LABELS[mode]}
                  onSelect={(mode) => state.selectThemeMode(mode)}
                  name={strings.theme_title}
                />
              }
            />
            <GroupedRow
              icon="notifications"
              title={strings.notifications_title}
              supporting={notificationsSummary}
              trailing={chevron}
              onClick={() => state.onNotifications()}
            />
          </GroupedRows>
          {ui.server !== undefined && (
            <GroupedRows>
              <ServerRow server={ui.server} onUpdate={() => state.updateServer()} />
            </GroupedRows>
          )}
          <GroupedRows>
            <AccountRow ui={ui} onSignOut={() => state.signOut()} />
          </GroupedRows>
        </div>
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
function AccountRow({ ui, onSignOut }: { ui: TSettingsUiState; onSignOut: () => void }) {
  let trailing = <TonalButton text={strings.sign_out} onClick={onSignOut} />;

  if (ui.isSigningOut) {
    trailing = (
      <span class="settings-progress">
        <Spinner />
      </span>
    );
  }

  return (
    <GroupedRow
      icon="account_circle"
      title={ui.username}
      supporting={
        <>
          <span>{ui.serverUrl}</span>
          {ui.signOutError !== undefined && (
            <span class="error-text">{accountErrorText(ui.signOutError)}</span>
          )}
        </>
      }
      trailing={trailing}
    />
  );
}

// The server's commit, its update's latest step, and Update, off while a run runs
function ServerRow({ server, onUpdate }: { server: TServer; onUpdate: () => void }) {
  let supporting: TOption<Child>;

  if (server.update !== undefined) {
    supporting = server.update.text;

    if (server.update.state === EServerUpdateState.Failed) {
      supporting = <span class="error-text">{server.update.text}</span>;
    }
  }

  return (
    <GroupedRow
      icon="dns"
      title={strings.server_version(server.commit)}
      supporting={supporting}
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
