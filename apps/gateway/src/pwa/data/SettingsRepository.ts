import type { EThemeMode, TSettingsSnapshot } from "../model/Settings";
import type { ThemeStore } from "./local/ThemeStore";
import { MutableState } from "./State";

// Every setting as one snapshot: the browser's theme, which applies at once and is kept in localStorage.
export class SettingsRepository {
  readonly #themeStore: ThemeStore;
  readonly settings: MutableState<TSettingsSnapshot>;

  constructor(themeStore: ThemeStore) {
    this.#themeStore = themeStore;
    this.settings = new MutableState<TSettingsSnapshot>({ theme: themeStore.theme });
  }

  setThemeMode(mode: EThemeMode) {
    const theme = { ...this.settings.value.theme, mode };
    this.settings.update((settings) => ({ ...settings, theme }));
    this.#themeStore.save(theme);
  }
}
