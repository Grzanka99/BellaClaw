import { describe, expect, test } from "bun:test";
import { EThemeMode } from "../../model/Settings";
import { createPwaTest, lastRequest, waitFor } from "../../test-utils";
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
      data: {
        canUpdate: true,
        commit: "abc1234",
        update: {
          runId: "run-1",
          text: "Update failed: no network.",
          state: "failed",
          outcome: "failed",
          updatedAt: 1,
        },
      },
    });
    const app = await pwa.startSignedIn();
    const state = new SettingsState(app.settings, app.accounts, app.push, app.server);

    const ui = await waitFor(state.uiState, (it) => it.server !== undefined);

    expect(ui.server).toEqual({
      commit: "abc1234",
      step: "Update failed: no network.",
      isFailed: true,
      isRunning: false,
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
    expect((await waitFor(state.uiState, (it) => it.server !== undefined)).server?.isRunning).toBe(
      false,
    );

    state.updateServer();

    const ui = await waitFor(state.uiState, (it) => it.server?.step !== undefined);
    expect(ui.server?.step).toBe("Checking for an update.");
    expect(ui.server?.isRunning).toBe(true);
    expect(lastRequest(pwa.requests, "/api/server/update")?.body).toEqual({});
  });
});
