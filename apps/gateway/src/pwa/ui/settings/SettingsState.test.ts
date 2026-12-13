import { describe, expect, test } from "bun:test";
import { EServerUpdateState } from "../../model/Server";
import { EThemeMode } from "../../model/Settings";
import { createPwaTest, lastRequest, serverAnswer, waitFor } from "../../test-utils";
import { SettingsState } from "./SettingsState";

describe("SettingsViewModelTest", () => {
  test("summarises provider, main model, personality and theme once they load", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);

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
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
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

  test("shows the server's commit and its update's latest step", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: serverAnswer("Update failed: no network.", "failed"),
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);

    const ui = await waitFor(state.uiState, (it) => it.server !== undefined);

    expect(ui.server).toEqual({
      commit: "abc1234",
      update: { text: "Update failed: no network.", state: EServerUpdateState.Failed },
    });
  });

  test("hides the server row when the account may not update", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: { canUpdate: true, commit: "abc1234" },
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
    await waitFor(state.uiState, (it) => it.server !== undefined);

    pwa.gateway.assistant.internalApi.getServer = async () => ({ data: { canUpdate: false } });
    app.server.refresh();

    await waitFor(state.uiState, (it) => it.server === undefined);
  });

  test("Update starts the server's update and shows the run, its button off while it runs", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: { canUpdate: true, commit: "abc1234" },
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);
    expect((await waitFor(state.uiState, (it) => it.server !== undefined)).server?.update).toBe(
      undefined,
    );

    state.updateServer();

    const ui = await waitFor(state.uiState, (it) => it.server?.update !== undefined);
    expect(ui.server?.update).toEqual({
      text: "Checking for an update.",
      state: EServerUpdateState.Running,
    });
    expect(lastRequest(pwa.requests, "/api/server/update")?.body).toEqual({});
  });
});
