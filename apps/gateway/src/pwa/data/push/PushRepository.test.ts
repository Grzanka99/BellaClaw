import { describe, expect, jest, test } from "bun:test";
import { deviceKeys } from "../../../test-utils";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import { EPushState, EPushStep } from "../../model/Push";
import { createPwaTest, lastRequest, MemoryStorage, waitFor } from "../../test-utils";
import { NotificationAskState } from "../../ui/chat/NotificationAskState";
import { InstallStore } from "../local/InstallStore";
import { MutableState } from "../State";

// two P-256 points, as the assistant's VAPID public key before and after it changed
const VAPID_KEY = deviceKeys(1).publicKey;
const NEW_VAPID_KEY = deviceKeys(0).publicKey;

describe("PushRepositoryTest", () => {
  test("a tap asks, subscribes with the server's key and registers; each page load registers again, replacing a subscription of an old key first; off unregisters", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.state.vapidPublicKey = VAPID_KEY;
    const app = await pwa.startSignedIn();
    const devices = pwa.gateway.assistant.devices;
    expect(app.push.state.value).toBe(EPushState.Off);

    await app.push.turnOn();
    expect(pwa.push.permissionState).toBe("granted");
    expect(pwa.push.subscription?.applicationServerKey).toBe(VAPID_KEY);
    expect(app.push.state.value).toBe(EPushState.On);
    const { endpoint, publicKey, authSecret } = pwa.push.subscription ?? {
      endpoint: "",
      publicKey: "",
      authSecret: "",
    };
    expect([...devices.values()].map((device) => device.registration)).toEqual([
      { endpoint, publicKey, authSecret },
    ]);

    // a page load with the session registers the same subscription again
    pwa.requests.length = 0;
    const reloaded = pwa.start();
    await reloaded.accounts.restore();
    await waitFor(reloaded.push.state, (state) => state === EPushState.On);
    await waitFor(
      reloaded.push.state,
      () => lastRequest(pwa.requests, "/api/device") !== undefined,
    );
    expect(lastRequest(pwa.requests, "/api/device")?.body).toEqual({
      endpoint,
      publicKey,
      authSecret,
    });

    // the server's key changed: the old subscription goes, a new one registers
    pwa.gateway.assistant.state.vapidPublicKey = NEW_VAPID_KEY;
    const rekeyed = pwa.start();
    await rekeyed.accounts.restore();
    await waitFor(rekeyed.push.state, () => pwa.push.subscription?.endpoint !== endpoint);
    expect(pwa.push.subscription?.applicationServerKey).toBe(NEW_VAPID_KEY);
    await waitFor(rekeyed.push.state, () =>
      [...devices.values()].some(
        (device) =>
          "endpoint" in device.registration &&
          device.registration.endpoint === pwa.push.subscription?.endpoint,
      ),
    );

    await rekeyed.push.turnOff();
    expect(pwa.push.subscription).toBeUndefined();
    expect(rekeyed.push.state.value).toBe(EPushState.Off);
    expect(devices.size).toBe(0);
  });

  test("a refused prompt blocks; without the server's key, or with an endpoint the server refuses, push is unavailable", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    expect(app.push.state.value).toBe(EPushState.Unavailable);
    await app.push.turnOn();
    expect(pwa.push.permissionState).toBe("default");

    pwa.gateway.assistant.state.vapidPublicKey = VAPID_KEY;
    pwa.push.host = "push.evil.test";
    const refused = pwa.start();
    await refused.accounts.restore();
    expect(refused.push.state.value).toBe(EPushState.Off);
    await refused.push.turnOn();
    expect(pwa.push.subscription).toBeUndefined();
    expect(refused.push.state.value).toBe(EPushState.Unavailable);
    expect(pwa.gateway.assistant.devices.size).toBe(0);

    pwa.push.permissionState = "default";
    pwa.push.promptAnswer = "denied";
    const denied = pwa.start();
    await denied.accounts.restore();
    await denied.push.turnOn();
    expect(denied.push.state.value).toBe(EPushState.Blocked);
    expect(pwa.push.subscription).toBeUndefined();
  });

  test("a registration that fails leaves notifications off with its error, and a tap tries again", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.state.vapidPublicKey = VAPID_KEY;
    const app = await pwa.startSignedIn();

    pwa.gateway.assistant.state.unreachableCalls = 1;
    await app.push.turnOn();
    expect(pwa.push.subscription).toBeDefined();
    expect(app.push.state.value).toBe(EPushState.Off);
    expect(app.push.registrationError.value).toEqual({
      step: EPushStep.Register,
      error: { kind: "server", status: 502, message: "The assistant is unavailable" },
    });
    expect(pwa.gateway.assistant.devices.size).toBe(0);

    await app.push.turnOn();
    expect(app.push.state.value).toBe(EPushState.On);
    expect(app.push.registrationError.value).toBeUndefined();
    expect(pwa.gateway.assistant.devices.size).toBe(1);
  });

  test("a subscription the browser refuses leaves notifications off with its error, and the ask stays", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.state.vapidPublicKey = VAPID_KEY;
    const app = await pwa.startSignedIn();
    const ask = new NotificationAskState(
      app.push,
      new InstallStore(new MemoryStorage()),
      new MutableState(true),
    );
    expect(ask.uiState.value.isShown).toBe(true);

    pwa.push.refusal = "AbortError: Registration failed - push service error";
    await app.push.turnOn();
    expect(pwa.push.permissionState).toBe("granted");
    expect(app.push.state.value).toBe(EPushState.Off);
    expect(app.push.registrationError.value).toEqual({
      step: EPushStep.Subscribe,
      message: "AbortError: Registration failed - push service error",
    });
    expect(ask.uiState.value.isShown).toBe(true);
    expect(ask.uiState.value.error).toEqual(app.push.registrationError.value);
    expect(pwa.gateway.assistant.devices.size).toBe(0);
  });

  test("a subscribe the browser never answers fails after 15 s, and a tap tries again", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.state.vapidPublicKey = VAPID_KEY;
    const app = await pwa.startSignedIn();

    jest.useFakeTimers();
    pwa.push.isStalled = true;
    const turnOn = app.push.turnOn();

    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }

    jest.advanceTimersByTime(15_000);
    await turnOn;
    jest.useRealTimers();
    expect(app.push.state.value).toBe(EPushState.Off);
    expect(app.push.registrationError.value).toEqual({
      step: EPushStep.Subscribe,
      message: "the browser did not answer",
    });

    pwa.push.isStalled = false;
    await app.push.turnOn();
    expect(app.push.state.value).toBe(EPushState.On);
    expect(pwa.gateway.assistant.devices.size).toBe(1);
  });

  test("a chat whose screen shows loses its notification", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();

    const close = app.chats.open(BELLACLAW_CHAT_ID);
    expect(pwa.push.closed).toEqual([]);
    app.foreground.value = true;
    expect(pwa.push.closed).toEqual([BELLACLAW_CHAT_ID]);
    close();
  });
});
