import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../data/AccountRepository";
import type { SettingsRepository } from "../data/SettingsRepository";
import { derived, type TState } from "../data/State";
import type { TThemeSettings } from "../model/Settings";

// What the whole app is drawn with: the theme, whether the server said who is signed in yet and
// whether it could not be reached meanwhile, which navigation graph shows, and whether a login
// link waits.
export type TAppUiState = {
  theme: TThemeSettings;
  isSessionKnown: boolean;
  isServerUnreachable: boolean;
  isSignedIn: boolean;
  hasPendingLink: boolean;
};

// App-wide UI state.
export class AppState {
  readonly #accounts: AccountRepository;
  readonly uiState: TState<TAppUiState>;

  constructor(settings: SettingsRepository, accounts: AccountRepository) {
    this.#accounts = accounts;
    this.uiState = derived(
      [
        settings.settings,
        accounts.session,
        accounts.isSessionKnown,
        accounts.isServerUnreachable,
        accounts.pendingLink,
      ],
      () => ({
        theme: settings.settings.value.theme,
        isSessionKnown: accounts.isSessionKnown.value,
        isServerUnreachable: accounts.isServerUnreachable.value,
        isSignedIn: accounts.session.value !== undefined,
        hasPendingLink: accounts.pendingLink.value !== undefined,
      }),
    );
  }

  // the page opened as /app?token=…: the link waits for the user's confirmation
  onAppLink(token: TOption<string>) {
    this.#accounts.openAppLink(token);
  }
}
