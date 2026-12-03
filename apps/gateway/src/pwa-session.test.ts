import { expect, setSystemTime, test } from "bun:test";
import { CLIENT_HEADER } from "./route-support";
import { createTestApp, deviceKeys, PASSWORD } from "./test-utils";

const DAY_MS = 24 * 60 * 60 * 1000;
const PWA_COOKIE_FLAGS = "Max-Age=7776000; Path=/; HttpOnly; Secure; SameSite=Strict";

test("register, login and link login of the PWA set its cookie session, with no token in the answer", async () => {
  const { send, sendPwa, register, token, cookieOf, store } = createTestApp();
  await register("bob", "signal:+200");

  const registered = await sendPwa("POST", "/api/register", {
    username: "alice",
    password: PASSWORD,
    activationCode: "open-sesame",
  });
  const loggedIn = await sendPwa("POST", "/api/login", { username: "alice", password: PASSWORD });
  const linked = await sendPwa("POST", "/api/link/login", { token: token("signal:+200") });

  for (const response of [registered, loggedIn, linked]) {
    expect(response.status).toBe(200);
    expect(response.headers.get("Set-Cookie")).toMatch(
      new RegExp(`^__Host-bellaclaw_app=[\\w-]+; ${PWA_COOKIE_FLAGS}$`),
    );
  }

  expect(await registered.json()).toEqual({ username: "alice", chats: [] });
  expect(await loggedIn.json()).toEqual({ username: "alice", chats: [] });
  expect(await linked.json()).toEqual({
    username: "bob",
    chats: [{ chatKey: "signal:+200", state: "active", linkedAt: 1_000 }],
  });

  // an app session of its own, with its own device id
  const alice = cookieOf(loggedIn);
  const aliceToken = alice.split("=")[1] ?? "";
  expect(store.findAppSessionDevice(aliceToken)).toBeString();
  expect(store.findAppSessionDevice(aliceToken)).not.toBe(
    store.findAppSessionDevice(cookieOf(registered).split("=")[1] ?? ""),
  );
  const me = await sendPwa("GET", "/api/me", undefined, alice);
  expect([me.status, await me.json()]).toEqual([200, { username: "alice", chats: [] }]);

  // the cookie is no bearer token, and no dashboard cookie
  expect(
    (await send("GET", "/api/me", undefined, `bellaclaw_dashboard_session=${aliceToken}`)).status,
  ).toBe(401);
  const asBearer = await sendPwa("GET", "/api/me", undefined, undefined, {
    Authorization: `Bearer ${aliceToken}`,
  });
  expect(asBearer.status).toBe(401);
});

test("a browser holding both cookies gets the dashboard's session without the PWA's header and the PWA's session with it", async () => {
  const { send, sendPwa, register, cookieOf } = createTestApp();
  const dashboard = await register("bob", "signal:+200");
  const pwa = cookieOf(
    await sendPwa("POST", "/api/register", {
      username: "alice",
      password: PASSWORD,
      activationCode: "open-sesame",
    }),
  );

  const both = `${dashboard.cookie}; ${pwa}`;

  expect((await (await send("GET", "/api/me", undefined, both, "bob")).json()).username).toBe(
    "bob",
  );
  expect((await (await sendPwa("GET", "/api/me", undefined, both)).json()).username).toBe("alice");
  // the dashboard's login starts a dashboard session
  const login = await send("POST", "/api/login", { username: "bob", password: PASSWORD }, both);
  expect(login.headers.get("Set-Cookie")).toStartWith("bellaclaw_dashboard_session=");
});

test("a write of the PWA needs the public Origin, and any request another site or the address bar started is refused", async () => {
  const { app, sendPwa, cookieOf, assistant } = createTestApp();
  const alice = cookieOf(
    await sendPwa("POST", "/api/register", {
      username: "alice",
      password: PASSWORD,
      activationCode: "open-sesame",
    }),
  );
  assistant.calls.length = 0;

  const noOrigin = await app.request("/api/personality", {
    method: "PUT",
    headers: { Cookie: alice, "Sec-Fetch-Site": "same-origin", [CLIENT_HEADER]: "pwa" },
    body: JSON.stringify({ bellaPersona: "Hi" }),
  });
  const foreign = await sendPwa("PUT", "/api/personality", { bellaPersona: "Hi" }, alice, {
    Origin: "https://evil.test",
  });
  expect([noOrigin.status, foreign.status]).toEqual([403, 403]);
  // a session start of the PWA keeps the rule too
  const login = await sendPwa(
    "POST",
    "/api/login",
    { username: "alice", password: PASSWORD },
    undefined,
    {
      Origin: "https://evil.test",
    },
  );
  expect(login.status).toBe(403);

  for (const site of ["cross-site", "same-site", "none"]) {
    const read = await sendPwa("GET", "/api/me", undefined, alice, { "Sec-Fetch-Site": site });
    const write = await sendPwa("PUT", "/api/personality", { bellaPersona: "Hi" }, alice, {
      "Sec-Fetch-Site": site,
    });
    expect([read.status, write.status]).toEqual([403, 403]);
  }

  expect(assistant.calls).toEqual([]);
  expect((await sendPwa("PUT", "/api/personality", { bellaPersona: "Hi" }, alice)).status).toBe(
    200,
  );
  // a request without Sec-Fetch-Site is served; its writes still need the public Origin
  const unmarked = await app.request("/api/me", {
    headers: { Cookie: alice, [CLIENT_HEADER]: "pwa" },
  });
  expect(unmarked.status).toBe(200);
});

test("a PWA session ends 90 days after its last request, and each request moves its end and its cookie; a bearer session has no end", async () => {
  const { sendApp, sendPwa, cookieOf } = createTestApp();
  const start = new Date("2026-01-01T00:00:00Z").getTime();

  try {
    setSystemTime(start);
    const alice = cookieOf(
      await sendPwa("POST", "/api/register", {
        username: "alice",
        password: PASSWORD,
        activationCode: "open-sesame",
      }),
    );
    const bearer = (
      await (await sendApp("POST", "/api/login", { username: "alice", password: PASSWORD })).json()
    ).token;

    setSystemTime(start + 89 * DAY_MS);
    const touched = await sendPwa("GET", "/api/me", undefined, alice);
    expect(touched.status).toBe(200);
    expect(touched.headers.get("Set-Cookie")).toBe(`${alice}; ${PWA_COOKIE_FLAGS}`);

    setSystemTime(start + 178 * DAY_MS);
    expect((await sendPwa("GET", "/api/me", undefined, alice)).status).toBe(200);

    setSystemTime(start + 268 * DAY_MS);
    expect((await sendPwa("GET", "/api/me", undefined, alice)).status).toBe(401);
    expect((await sendApp("GET", "/api/me", undefined, bearer)).status).toBe(200);
  } finally {
    setSystemTime();
  }
});

test("PWA logout unregisters the session's device, ends the session, clears the cookie and the site's data; when the assistant cannot, the session stays", async () => {
  const { sendPwa, cookieOf, store, assistant } = createTestApp();
  const alice = cookieOf(
    await sendPwa("POST", "/api/register", {
      username: "alice",
      password: PASSWORD,
      activationCode: "open-sesame",
    }),
  );
  const deviceId = store.findAppSessionDevice(alice.split("=")[1] ?? "") ?? "";
  const publicId = store.findCredentials("alice")?.publicId ?? "";
  assistant.devices.set(deviceId, { accountId: publicId, registration: deviceKeys(0) });

  assistant.state.unreachableCalls = 1;
  expect((await sendPwa("POST", "/api/logout", undefined, alice)).status).toBe(502);
  expect(assistant.devices.has(deviceId)).toBe(true);
  expect((await sendPwa("GET", "/api/me", undefined, alice)).status).toBe(200);

  const loggedOut = await sendPwa("POST", "/api/logout", undefined, alice);
  expect([loggedOut.status, await loggedOut.json()]).toEqual([200, { ok: true }]);
  expect(loggedOut.headers.get("Clear-Site-Data")).toBe('"cache", "storage"');
  expect(loggedOut.headers.get("Set-Cookie")).toBe(
    "__Host-bellaclaw_app=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict",
  );
  expect(assistant.devices.has(deviceId)).toBe(false);
  expect((await sendPwa("GET", "/api/me", undefined, alice)).status).toBe(401);
});

test("a new password set through a login link ends the account's PWA sessions", async () => {
  const { send, sendPwa, register, token, cookieOf } = createTestApp();
  await register("alice", "signal:+100");
  const pwa = cookieOf(
    await sendPwa("POST", "/api/login", { username: "alice", password: PASSWORD }),
  );

  const reset = await send("POST", "/api/link/login", {
    token: token("signal:+100"),
    password: "another good password",
  });
  expect(reset.status).toBe(200);
  expect((await sendPwa("GET", "/api/me", undefined, pwa)).status).toBe(401);
});
