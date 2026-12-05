import { describe, expect, test } from "bun:test";
import { registerApp } from "../../test-utils";
import { EThemeMode } from "../model/Settings";
import { createPwaTest, PASSWORD } from "../test-utils";
import { AppState } from "./AppState";

describe("AppViewModelTest", () => {
  test("theme follows the settings", () => {
    const { settings, accounts } = createPwaTest().start();
    const app = new AppState(settings, accounts);

    settings.setThemeMode(EThemeMode.Light);

    expect(app.uiState.value.theme.mode).toBe(EThemeMode.Light);
  });

  // the session is whoever the server says the cookie belongs to
  test("follows the session, from the server's answer on", async () => {
    const pwa = createPwaTest();
    await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
    await pwa.start().accounts.signIn("ada", PASSWORD);
    const { settings, accounts, chats } = pwa.start();
    const app = new AppState(settings, accounts);
    expect(app.uiState.value.isSessionKnown).toBe(false);

    await accounts.restore();

    expect(app.uiState.value.isSessionKnown).toBe(true);
    expect(app.uiState.value.isSignedIn).toBe(true);

    // the session ended on the server: any signed-in request answers 401
    pwa.cookies.clear();
    await chats.refreshList();

    expect(app.uiState.value.isSignedIn).toBe(false);
  });

  test("the session stays unknown while the server cannot be reached, and is asked again", async () => {
    const pwa = createPwaTest();
    const { settings, accounts } = pwa.start();
    const app = new AppState(settings, accounts);
    pwa.browser.offline = true;

    const restoring = accounts.restore();
    await Bun.sleep(5);
    expect(app.uiState.value.isSessionKnown).toBe(false);
    pwa.browser.offline = false;
    await restoring;

    expect(app.uiState.value.isSessionKnown).toBe(true);
    expect(app.uiState.value.isSignedIn).toBe(false);
  });

  test("a login link waits for confirmation without a request", () => {
    const pwa = createPwaTest();
    const { settings, accounts } = pwa.start();
    const app = new AppState(settings, accounts);

    app.onAppLink("t");

    expect(app.uiState.value.hasPendingLink).toBe(true);
    expect(pwa.requests).toEqual([]);
  });

  test("an unusable login link waits too, so the confirmation can say why", () => {
    const { settings, accounts } = createPwaTest().start();
    const app = new AppState(settings, accounts);

    app.onAppLink(undefined);

    expect(app.uiState.value.hasPendingLink).toBe(true);
  });
});
