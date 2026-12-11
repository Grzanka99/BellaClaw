import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../data/AccountRepository";
import type { SettingsRepository } from "../data/SettingsRepository";
import { derived, MutableState, type TState } from "../data/State";
import type { TThemeSettings } from "../model/Settings";

// What the whole app is drawn with: the theme, whether the server said who is signed in yet and
// whether it could not be reached meanwhile, which navigation graph shows, whether a login link
// waits, and the chat a tapped notification opens, until it is opened.
export type TAppUiState = {
  theme: TThemeSettings;
  isSessionKnown: boolean;
  isServerUnreachable: boolean;
  isSignedIn: boolean;
  hasPendingLink: boolean;
  chatToOpen: TOption<string>;
};

// App-wide UI state.
export class AppState {
  readonly #accounts: AccountRepository;
  readonly #chatToOpen = new MutableState<TOption<string>>(undefined);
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
        this.#chatToOpen,
      ],
      () => ({
        theme: settings.settings.value.theme,
        isSessionKnown: accounts.isSessionKnown.value,
        isServerUnreachable: accounts.isServerUnreachable.value,
        isSignedIn: accounts.session.value !== undefined,
        hasPendingLink: accounts.pendingLink.value !== undefined,
        chatToOpen: this.#chatToOpen.value,
      }),
    );
    // a tapped notification opens its chat only signed in
    accounts.isSessionKnown.subscribe(() => {
      if (accounts.isSessionKnown.value && accounts.session.value === undefined) {
        this.#chatToOpen.value = undefined;
      }
    });
  }

  // A notification of chatId was tapped, or the chat was created or is to show after a delete; it
  // opens once signed in
  onOpenChat(chatId: string) {
    if (this.#accounts.isSessionKnown.value && this.#accounts.session.value === undefined) {
      return;
    }

    this.#chatToOpen.value = chatId;
  }

  onChatOpened() {
    this.#chatToOpen.value = undefined;
  }

  // the page opened as /app?token=…: the link waits for the user's confirmation
  onAppLink(token: TOption<string>) {
    this.#accounts.openAppLink(token);
  }
}
