import { describe, expect, test } from "bun:test";
import { EThemeMode } from "../../model/Settings";
import { createPwaTest, waitFor } from "../../test-utils";
import { SettingsState } from "./SettingsState";

describe("SettingsViewModelTest", () => {
  test("summarises provider, main model, personality and theme once they load", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push);

    app.settings.setThemeMode(EThemeMode.Dark);
    const ui = await waitFor(
      state.uiState,
      (it) => it.models.kind === "loaded" && it.personalityInChats.kind === "loaded",
    );

    expect(ui.models).toEqual({
      kind: "loaded",
      value: { provider: "opencode-go", mainModel: "Kimi K3.1 Pro" },
    });
    expect(ui.personalityInChats).toEqual({ kind: "loaded", value: true });
    expect(ui.themeMode).toBe(EThemeMode.Dark);
  });

  test("signing out drops the account's settings and keeps the theme", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push);
    app.settings.setThemeMode(EThemeMode.Dark);
    await waitFor(
      state.uiState,
      (it) => it.models.kind === "loaded" && it.personalityInChats.kind === "loaded",
    );

    await state.signOut();

    const settings = app.settings.settings.value;
    expect(settings.models).toEqual({ kind: "loading" });
    expect(settings.personality).toEqual({ kind: "loading" });
    expect(settings.theme.mode).toBe(EThemeMode.Dark);
    expect(app.sessionStore.session.value).toBeUndefined();
  });
});
