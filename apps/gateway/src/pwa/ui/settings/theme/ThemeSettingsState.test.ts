import { describe, expect, test } from "bun:test";
import { EThemeMode } from "../../../model/Settings";
import { createPwaTest } from "../../../test-utils";
import { ThemeSettingsState } from "./ThemeSettingsState";

describe("ThemeSettingsViewModelTest", () => {
  test("mode applies at once and survives a restart", () => {
    const pwa = createPwaTest();
    const state = new ThemeSettingsState(pwa.start().settings);
    expect(state.uiState.value).toEqual({ mode: EThemeMode.System });

    state.selectMode(EThemeMode.Dark);

    expect(state.uiState.value).toEqual({ mode: EThemeMode.Dark });
    expect(pwa.start().settings.settings.value.theme).toEqual({ mode: EThemeMode.Dark });
  });
});
