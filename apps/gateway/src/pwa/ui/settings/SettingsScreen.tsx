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

type TSettingsScreenProps = { state: SettingsState; onBack: () => void; onOpenTheme: () => void };

// The theme row and the account
export function SettingsScreen({ state, onBack, onOpenTheme }: TSettingsScreenProps) {
  const ui = useStateValue(state.uiState);

  return (
    <div class="screen">
      <BackTopBar title={strings.settings_title} onBack={onBack} />
      <div class="screen-content">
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
