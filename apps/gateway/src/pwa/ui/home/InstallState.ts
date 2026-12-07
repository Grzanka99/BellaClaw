import type { TOption } from "@bellaclaw/shared";
import type { InstallStore } from "../../data/local/InstallStore";
import { derived, MutableState, type TState } from "../../data/State";

// showCard: Chrome offered the install and the card was not dismissed. showHomeScreenSheet: Safari
// on iPhone outside the Home Screen, and the sheet was not dismissed
export type TInstallUiState = { showCard: boolean; showHomeScreenSheet: boolean };

// What the web app offers in place of an app store: Chrome's install prompt, held back for the
// drawer's card, and the Add to Home Screen steps for Safari on iPhone, which has no prompt.
export class InstallState {
  readonly #store: InstallStore;
  readonly #prompt = new MutableState<TOption<BeforeInstallPromptEvent>>(undefined);
  readonly #cardDismissed: MutableState<boolean>;
  readonly #sheetDismissed: MutableState<boolean>;
  readonly uiState: TState<TInstallUiState>;

  // isHomeScreenMissing: Safari on iPhone, not opened from the Home Screen
  constructor(store: InstallStore, isHomeScreenMissing: boolean) {
    this.#store = store;
    this.#cardDismissed = new MutableState(store.isInstallCardDismissed);
    this.#sheetDismissed = new MutableState(store.isHomeScreenSheetDismissed);
    this.uiState = derived([this.#prompt, this.#cardDismissed, this.#sheetDismissed], () => ({
      showCard: this.#prompt.value !== undefined && !this.#cardDismissed.value,
      showHomeScreenSheet: isHomeScreenMissing && !this.#sheetDismissed.value,
    }));
  }

  // Chrome can install the app now
  onInstallPrompt(event: BeforeInstallPromptEvent) {
    this.#prompt.value = event;
  }

  // the app was installed, from the card or from Chrome's menu
  onInstalled() {
    this.#prompt.value = undefined;
  }

  // Chrome's prompt can be shown once; after an answer the card goes, and Chrome offers it again
  // only if the user turned it down
  async install() {
    const prompt = this.#prompt.value;

    if (prompt === undefined) {
      return;
    }

    this.#prompt.value = undefined;
    await prompt.prompt();
  }

  // for good
  dismissCard() {
    this.#store.dismissInstallCard();
    this.#cardDismissed.value = true;
  }

  // until the page loads again
  dismissSheetForNow() {
    this.#sheetDismissed.value = true;
  }

  dismissSheetForGood() {
    this.#store.dismissHomeScreenSheet();
    this.#sheetDismissed.value = true;
  }
}
