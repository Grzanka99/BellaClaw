import type { SettingsRepository } from "../../../data/SettingsRepository";
import { derived, type TState } from "../../../data/State";
import type { EThemeMode } from "../../../model/Settings";

export type TThemeSettingsUiState = { mode: EThemeMode };

// Theme changes apply at once; there is no Save.
export class ThemeSettingsState {
  readonly #settings: SettingsRepository;
  readonly uiState: TState<TThemeSettingsUiState>;

  constructor(settings: SettingsRepository) {
    this.#settings = settings;
    this.uiState = derived([settings.settings], () => ({
      mode: settings.settings.value.theme.mode,
    }));
  }

  selectMode(mode: EThemeMode) {
    this.#settings.setThemeMode(mode);
  }
}
