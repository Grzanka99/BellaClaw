import { describe, expect, test } from "bun:test";
import { registerApp } from "../../../test-utils";
import { createPwaTest, lastRequest, ORIGIN, PASSWORD } from "../../test-utils";
import { SignInState } from "./SignInState";

describe("SignInViewModelTest", () => {
  test("signs in, loading meanwhile, and keeps the session", async () => {
    const pwa = createPwaTest();
    await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
    const { accounts } = pwa.start();
    const state = new SignInState(accounts);

    state.onUsernameChange(" ada ");
    state.onPasswordChange(PASSWORD);
    expect(state.uiState.value.canSignIn).toBe(true);
    const signingIn = state.signIn();

    expect(state.uiState.value.isLoading).toBe(true);
    await signingIn;
    expect(state.uiState.value.isLoading).toBe(false);
    expect(state.uiState.value.error).toBeUndefined();
    expect(accounts.session.value).toEqual({ username: "ada" });
    expect(lastRequest(pwa.requests, "/api/login")?.body).toEqual({
      username: "ada",
      password: PASSWORD,
    });
  });

  test("shows the server's refusal and stays signed out", async () => {
    const pwa = createPwaTest();
    await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
    const { accounts } = pwa.start();
    const state = new SignInState(accounts);

    state.onUsernameChange("ada");
    state.onPasswordChange("wrong password");
    await state.signIn();

    expect(state.uiState.value.error).toEqual({
      kind: "server",
      status: 401,
      message: "Wrong username or password",
    });
    expect(accounts.session.value).toBeUndefined();
  });

  test("shows a network failure", async () => {
    const pwa = createPwaTest();
    const state = new SignInState(pwa.start().accounts);
    pwa.browser.offline = true;

    state.onUsernameChange("ada");
    state.onPasswordChange(PASSWORD);
    await state.signIn();

    expect(state.uiState.value.error).toEqual({ kind: "network" });
  });

  test("a pasted code waits for confirmation and sends nothing", () => {
    const pwa = createPwaTest();
    const { accounts } = pwa.start();
    const state = new SignInState(accounts);

    state.onCodeChange(` bellaclaw://login?server=${encodeURIComponent(ORIGIN)}&token=t `);
    state.useCode();

    expect(accounts.pendingLink.value).toEqual({
      kind: "usable",
      link: { serverUrl: ORIGIN, token: "t" },
      fromAppPage: false,
    });
    expect(state.uiState.value.code).toBe("");
    expect(state.uiState.value.codeProblem).toBeUndefined();
    expect(pwa.requests).toEqual([]);
  });

  test("a pasted code that is not a usable link is refused in place", () => {
    const pwa = createPwaTest();
    const { accounts } = pwa.start();
    const state = new SignInState(accounts);

    state.onCodeChange(`${ORIGIN}/app?token=t`);
    state.useCode();

    expect(state.uiState.value.codeProblem).toEqual({ kind: "notALoginLink" });
    expect(accounts.pendingLink.value).toBeUndefined();
    state.onCodeChange("bellaclaw://login?token=t");
    expect(state.uiState.value.codeProblem).toBeUndefined();
    state.useCode();
    expect(state.uiState.value.codeProblem).toEqual({ kind: "incomplete" });
  });

  // the PWA's server is its own origin
  test("a pasted code of another server is refused in place and sends nothing", () => {
    const pwa = createPwaTest();
    const { accounts } = pwa.start();
    const state = new SignInState(accounts);

    state.onCodeChange(pwa.code("signal:+48123", "https://other.example.com"));
    state.useCode();

    expect(state.uiState.value.codeProblem).toEqual({ kind: "otherServer" });
    expect(accounts.pendingLink.value).toBeUndefined();
    expect(pwa.requests).toEqual([]);
  });
});
