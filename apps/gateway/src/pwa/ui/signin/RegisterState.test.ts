import { describe, expect, test } from "bun:test";
import { createPwaTest, lastRequest, PASSWORD } from "../../test-utils";
import { RegisterState } from "./RegisterState";

describe("RegisterViewModelTest", () => {
  test("creates the account with the activation code, loading meanwhile, and keeps the session", async () => {
    const pwa = createPwaTest();
    const { accounts } = pwa.start();
    const state = new RegisterState(accounts);

    state.onUsernameChange("ada");
    state.onPasswordChange(PASSWORD);
    state.onActivationCodeChange(" open-sesame ");
    expect(state.uiState.value.canRegister).toBe(true);
    const registering = state.register();

    expect(state.uiState.value.isLoading).toBe(true);
    await registering;
    expect(state.uiState.value.error).toBeUndefined();
    expect(accounts.session.value).toEqual({ username: "ada" });
    const body = lastRequest(pwa.requests, "/api/register")?.body;
    expect(body).toEqual({ username: "ada", password: PASSWORD, activationCode: "open-sesame" });
  });

  test("shows each refusal in the server's words", async () => {
    const pwa = createPwaTest();
    const { accounts, sessionStore } = pwa.start();
    const taken = new RegisterState(accounts);
    taken.onUsernameChange("ada");
    taken.onPasswordChange(PASSWORD);
    taken.onActivationCodeChange("open-sesame");
    await taken.register();
    sessionStore.none();

    async function refusal(username: string, code: string) {
      const state = new RegisterState(accounts);
      state.onUsernameChange(username);
      state.onPasswordChange(PASSWORD);
      state.onActivationCodeChange(code);
      await state.register();

      return state.uiState.value.error;
    }

    expect(await refusal("ada", "open-sesame")).toEqual({
      kind: "server",
      status: 409,
      message: "This username is taken",
    });

    for (let attempt = 0; attempt < 5; attempt++) {
      expect(await refusal("bob", "wrong")).toEqual({
        kind: "server",
        status: 400,
        message: "Wrong activation code",
      });
    }

    expect(await refusal("bob", "wrong")).toEqual({
      kind: "server",
      status: 429,
      message: "Too many wrong activation codes. Try again in 15 minutes",
    });

    const closed = createPwaTest();
    closed.gateway.assistant.state.activationCode = undefined;
    const state = new RegisterState(closed.start().accounts);
    state.onUsernameChange("bob");
    state.onPasswordChange(PASSWORD);
    state.onActivationCodeChange("open-sesame");
    await state.register();
    expect(state.uiState.value.error).toEqual({
      kind: "server",
      status: 403,
      message: "Registration with an activation code is closed",
    });
    expect(accounts.session.value).toBeUndefined();
  });

  test("needs every field", async () => {
    const pwa = createPwaTest();
    const state = new RegisterState(pwa.start().accounts);

    state.onUsernameChange("ada");
    state.onPasswordChange(PASSWORD);
    expect(state.uiState.value.canRegister).toBe(false);
    await state.register();

    expect(pwa.requests).toEqual([]);
  });
});
