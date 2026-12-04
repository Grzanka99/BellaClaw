const INSTALL_CARD_KEY = "installCardDismissed";
const HOME_SCREEN_SHEET_KEY = "homeScreenSheetDismissed";

// What only the web app keeps: whether the install card (Android Chrome) and the Add to Home
// Screen sheet (iPhone Safari) were dismissed for good, in localStorage.
export class InstallStore {
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  get isInstallCardDismissed(): boolean {
    return this.#storage.getItem(INSTALL_CARD_KEY) === "true";
  }

  dismissInstallCard() {
    this.#storage.setItem(INSTALL_CARD_KEY, "true");
  }

  get isHomeScreenSheetDismissed(): boolean {
    return this.#storage.getItem(HOME_SCREEN_SHEET_KEY) === "true";
  }

  dismissHomeScreenSheet() {
    this.#storage.setItem(HOME_SCREEN_SHEET_KEY, "true");
  }
}
