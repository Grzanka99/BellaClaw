import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../../data/AccountRepository";
import type { SettingsRepository } from "../../data/SettingsRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TAccountError } from "../../model/Account";
import type { EThemeMode } from "../../model/Settings";

// serverUrl: the page's own origin, which is the server
export type TSettingsUiState = {
  themeMode: EThemeMode;
  username: string;
  serverUrl: string;
  isSigningOut: boolean;
  signOutError: TOption<TAccountError>;
};

type TSignOut = { isRunning: boolean; error: TOption<TAccountError> };

// Settings: the theme row and the account.
export class SettingsState {
  readonly #accounts: AccountRepository;
  readonly #signOut = new MutableState<TSignOut>({ isRunning: false, error: undefined });
  readonly uiState: TState<TSettingsUiState>;

  constructor(settings: SettingsRepository, accounts: AccountRepository) {
    this.#accounts = accounts;
    this.uiState = derived([settings.settings, accounts.session, this.#signOut], () => ({
      themeMode: settings.settings.value.theme.mode,
      username: accounts.session.value?.username ?? "",
      serverUrl: accounts.origin,
      isSigningOut: this.#signOut.value.isRunning,
      signOutError: this.#signOut.value.error,
    }));
  }

  // a success or a 401 ends the session, which returns the app to sign-in; another failure keeps
  // it and shows why
  async signOut() {
    if (this.#signOut.value.isRunning) {
      return;
    }

    this.#signOut.value = { isRunning: true, error: undefined };
    const error = await this.#accounts.signOut();
    this.#signOut.value = { isRunning: false, error };
  }
}
