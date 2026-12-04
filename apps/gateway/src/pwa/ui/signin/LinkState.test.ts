import { describe, expect, test } from "bun:test";
import { registerApp } from "../../../test-utils";
import { createPwaTest, lastRequest, ORIGIN, PASSWORD, waitFor } from "../../test-utils";
import { ELinkStep, LinkState } from "./LinkState";

// the app and a link screen on the link of chatKey from the !app page, signed in as username
async function openLink(chatKey: string, username?: string) {
  const pwa = createPwaTest();
  const app = pwa.start();

  if (username !== undefined) {
    await registerApp(pwa.gateway.sendApp, pwa.gateway.store, username);
    await app.accounts.signIn(username, PASSWORD);
  }

  const token = pwa.appLink(chatKey);
  app.accounts.openAppLink(token);
  const sent = pwa.requests.length;

  return { pwa, ...app, token, sent, state: new LinkState(app.accounts) };
}

describe("LinkViewModelTest", () => {
  test("a waiting link gives its confirmation as the first state, and nothing is sent before the user continues", async () => {
    const { pwa, state } = await openLink("signal:+48123");

    expect(state.uiState.value.step).toBe(ELinkStep.Confirm);
    expect(state.uiState.value.serverUrl).toBe(ORIGIN);
    expect(pwa.requests).toEqual([]);
  });

  test("continuing checks the link on its server, loading meanwhile", async () => {
    const pwa = createPwaTest();
    const { accounts } = pwa.start();
    accounts.openAppLink("link1");
    const state = new LinkState(accounts);

    const checking = state.check();
    expect(state.uiState.value.isLoading).toBe(true);
    await checking;

    expect(state.uiState.value.step).toBe(ELinkStep.Invalid);
    expect(state.uiState.value.isLoading).toBe(false);
    const request = lastRequest(pwa.requests, "/api/link/check");
    expect(request?.body).toEqual({ token: "link1" });
    expect(request?.headers.get("X-BellaClaw-Client")).toBe("pwa");
  });

  test("a failed check stays on the confirmation with the error", async () => {
    const { pwa, state } = await openLink("signal:+48123");
    pwa.gateway.assistant.state.unreachableCalls = 1;

    await state.check();

    expect(state.uiState.value.step).toBe(ELinkStep.Confirm);
    expect(state.uiState.value.error).toEqual({
      kind: "server",
      status: 502,
      message: "The assistant is unavailable",
    });
  });

  test("signed out, a linked chat shows the chat and its account, then signs in with the link only", async () => {
    const pwa = createPwaTest();
    await pwa.gateway.register("ada", "signal:+48123");
    const { accounts } = pwa.start();
    accounts.openAppLink(pwa.appLink("signal:+48123"));
    const state = new LinkState(accounts);

    await state.check();
    expect(state.uiState.value.step).toBe(ELinkStep.Linked);
    expect(state.uiState.value.chat).toBe("Signal +48123");
    expect(state.uiState.value.accountName).toBe("ada");

    await state.signInLinked();

    expect(state.uiState.value.isMissing).toBe(true);
    expect(accounts.session.value).toEqual({ username: "ada" });
    expect(accounts.pendingLink.value).toBeUndefined();
    const body = lastRequest(pwa.requests, "/api/link/login")?.body;
    expect(Object.keys(body ?? {})).toEqual(["token"]);
  });

  test("signed out, a chat with no account shows the chat, then creates an account with the link", async () => {
    const { pwa, accounts, state, token } = await openLink("discord:42");

    await state.check();
    expect(state.uiState.value.step).toBe(ELinkStep.Unlinked);
    expect(state.uiState.value.chat).toBe("Discord 42");
    expect(state.uiState.value.createAccount).toBe(true);

    state.onUsernameChange("ada");
    state.onPasswordChange(PASSWORD);
    expect(state.uiState.value.canSubmitAccount).toBe(true);
    await state.submitAccount();

    expect(state.uiState.value.isMissing).toBe(true);
    expect(accounts.session.value).toEqual({ username: "ada" });
    expect(lastRequest(pwa.requests, "/api/register")?.body).toEqual({
      username: "ada",
      password: PASSWORD,
      token,
    });
  });

  test("signed out, a chat with no account signs in to an existing account with the link, and shows a refusal", async () => {
    const { pwa, accounts, state, token } = await openLink("signal:+48123");
    await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
    await state.check();

    state.onCreateAccountChange(false);
    state.onUsernameChange("ada");
    state.onPasswordChange("wrong password");
    await state.submitAccount();

    expect(state.uiState.value.step).toBe(ELinkStep.Unlinked);
    expect(state.uiState.value.createAccount).toBe(false);
    expect(state.uiState.value.error).toEqual({
      kind: "server",
      status: 401,
      message: "Wrong username or password",
    });
    expect(accounts.session.value).toBeUndefined();
    expect(lastRequest(pwa.requests, "/api/login")?.body).toEqual({
      username: "ada",
      password: "wrong password",
      token,
    });
  });

  test("signed in on the link's server, it checks the link, then offers to connect the chat it names", async () => {
    const { pwa, accounts, state, token, sent } = await openLink("signal:+48123", "ada");
    expect(state.uiState.value.step).toBe(ELinkStep.Confirm);
    expect(pwa.requests.length).toBe(sent);

    await state.check();
    expect(state.uiState.value.step).toBe(ELinkStep.Connect);
    expect(state.uiState.value.chat).toBe("Signal +48123");
    expect(state.uiState.value.accountName).toBe("ada");
    expect(pwa.requests.at(-1)?.path).toBe("/api/link/check");

    await state.connect();

    expect(state.uiState.value.step).toBe(ELinkStep.Connected);
    const request = lastRequest(pwa.requests, "/api/link");
    expect(request?.headers.get("Cookie")).toContain("__Host-bellaclaw_app=");
    expect(request?.headers.get("X-BellaClaw-Client")).toBe("pwa");
    expect(request?.body).toEqual({ token });

    state.dismiss();
    expect((await waitFor(state.uiState, (value) => value.isMissing)).isMissing).toBe(true);
    expect(accounts.session.value).toEqual({ username: "ada" });
  });

  test("signed in, a chat of this account already says so and connects nothing", async () => {
    const pwa = createPwaTest();
    await pwa.gateway.register("ada", "signal:+48123");
    const { accounts } = pwa.start();
    await accounts.signIn("ada", PASSWORD);
    accounts.openAppLink(pwa.appLink("signal:+48123"));
    const sent = pwa.requests.length;
    const state = new LinkState(accounts);

    await state.check();

    expect(state.uiState.value.step).toBe(ELinkStep.AlreadyConnected);
    expect(state.uiState.value.chat).toBe("Signal +48123");
    expect(pwa.requests.length).toBe(sent + 1);
  });

  test("signed in, a chat of another account says so and connects nothing", async () => {
    const pwa = createPwaTest();
    await pwa.gateway.register("eve", "signal:+48999");
    await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
    const { accounts } = pwa.start();
    await accounts.signIn("ada", PASSWORD);
    accounts.openAppLink(pwa.appLink("signal:+48999"));
    const sent = pwa.requests.length;
    const state = new LinkState(accounts);

    await state.check();

    expect(state.uiState.value.step).toBe(ELinkStep.OtherAccount);
    expect(state.uiState.value.chat).toBe("Signal +48999");
    expect(state.uiState.value.accountName).toBe("ada");
    expect(pwa.requests.length).toBe(sent + 1);
  });

  test("a 401 while connecting ends the session, empties the site data and offers the signed-out choices without loading the page again", async () => {
    const { pwa, accounts, state } = await openLink("signal:+48123", "ada");
    await state.check();
    expect(state.uiState.value.step).toBe(ELinkStep.Connect);
    pwa.cookies.clear();

    await state.connect();

    expect(state.uiState.value.step).toBe(ELinkStep.Unlinked);
    expect(accounts.session.value).toBeUndefined();
    expect(pwa.browser.cleared).toBe(1);
    expect(pwa.browser.reloads).toBe(0);
  });

  test("an unusable link says why", () => {
    const pwa = createPwaTest();
    const { accounts } = pwa.start();
    accounts.openAppLink(undefined);

    const state = new LinkState(accounts);

    expect(state.uiState.value.step).toBe(ELinkStep.Unusable);
    expect(state.uiState.value.problem).toEqual({ kind: "incomplete" });
    expect(pwa.requests).toEqual([]);
  });

  test("a link that arrives while one waits is dropped", async () => {
    const { accounts, state, token } = await openLink("signal:+48123");

    accounts.openCode(`bellaclaw://login?server=${encodeURIComponent(ORIGIN)}&token=link2`);

    expect(accounts.pendingLink.value).toMatchObject({ link: { token } });
    state.dismiss();
    expect(state.uiState.value.isMissing).toBe(true);
    expect(accounts.pendingLink.value).toBeUndefined();
  });

  test("no waiting link means the screen closes", () => {
    const pwa = createPwaTest();
    const state = new LinkState(pwa.start().accounts);

    expect(state.uiState.value.isMissing).toBe(true);
  });

  test("the !app page's link offers the Android app with the same link, and a pasted code does not", async () => {
    const { state, token, accounts } = await openLink("signal:+48123");
    const query = `server=${encodeURIComponent(ORIGIN)}&token=${encodeURIComponent(token)}`;

    expect(state.uiState.value.appLink).toEqual({
      openLink: `intent://login?${query}#Intent;scheme=bellaclaw;package=one.scary.bellaclaw;end`,
      code: `bellaclaw://login?${query}`,
    });

    state.dismiss();
    accounts.openCode(`bellaclaw://login?${query}`);
    expect(new LinkState(accounts).uiState.value.appLink).toBeUndefined();
  });
});
