import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rm, stat } from "node:fs/promises";
import { appDevicesTable, EEventType, eventsTable } from "@bellaclaw/database";
import {
  GATEWAY_PRESENCE_PATH,
  GATEWAY_VAPID_PUBLIC_KEY_PATH,
  gatewayAccountDevicePath,
  gatewayAccountDevicesPath,
  isP256PublicKey,
} from "@bellaclaw/shared";
import { asc, eq } from "drizzle-orm";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { IdentityService } from "../identity";
import { handleInternalApiRequest, setupInternalApi } from "../internal-api";
import { internalRequest, TEST_SECRET } from "../internal-api/test-utils";
import { AppChannel } from ".";

// real P-256 public keys, uncompressed, base64url
const PUBLIC_KEYS = [
  "BA45xSmkpu16iOb3SDdemng3MY0BBUBpXQTZ9_u_XrgBhMbbDrSUSmJs3hm6zHVYq1DuFSV7hLcvavZQMDe4UkM",
  "BK0NaeMoGRCI4PAxQ1dSlLqaFvREgqUAxC-3HUWgt3y8p-tA24e65EW5mBBtfZ4psKk118_YVeyD9_YEMuKyxWM",
];

// RFC 8291 key material of PUBLIC_KEYS[index], base64url
function keys(index: number) {
  return {
    publicKey: PUBLIC_KEYS[index] ?? "",
    authSecret: Buffer.from(new Uint8Array(16).fill(index + 1)).toString("base64url"),
  };
}

function reset() {
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(IdentityService, { _instance: undefined });
  Object.assign(AppChannel, { _instance: undefined });
}

function register(accountId: string, deviceId: string, fcmToken: string, index: number) {
  return internalRequest(
    "PUT",
    gatewayAccountDevicePath(accountId, deviceId),
    JSON.stringify({ fcmToken, ...keys(index) }),
  );
}

function unregister(accountId: string, deviceId: string) {
  return internalRequest("DELETE", gatewayAccountDevicePath(accountId, deviceId));
}

function devices() {
  return DatabaseConnector.instance.database
    .select({
      id: appDevicesTable.id,
      accountId: appDevicesTable.accountId,
      fcmToken: appDevicesTable.fcmToken,
      endpoint: appDevicesTable.endpoint,
      publicKey: appDevicesTable.publicKey,
      authSecret: appDevicesTable.authSecret,
    })
    .from(appDevicesTable);
}

async function start() {
  await AppChannel.instance.setup();
  setupInternalApi();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
}

// the edge's live connection, open until the returned function closes it
async function openEdgeConnection() {
  const aborted = new AbortController();
  const response = await handleInternalApiRequest(
    new Request("http://internal/internal/stream", {
      headers: { Authorization: `Bearer ${TEST_SECRET}` },
      signal: aborted.signal,
    }),
    TEST_SECRET,
  );
  const reader = response.body?.getReader();
  await reader?.read();

  return async () => {
    aborted.abort();
    await reader?.cancel();
  };
}

beforeEach(async () => {
  reset();
  await resetEventTables();
  await DatabaseConnector.instance.database.delete(appDevicesTable);
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  await DatabaseConnector.instance.database.delete(appDevicesTable);
  reset();
});

describe("AppChannel devices", () => {
  test("registering an id again keeps one device with the new token and keys", async () => {
    await start();

    expect(await (await register("acct-1", "phone-1", "token-a", 0)).json()).toEqual({
      deviceId: "phone-1",
    });
    expect((await register("acct-1", "phone-1", "token-b", 1)).status).toBe(200);

    expect(await devices()).toEqual([
      { id: "phone-1", accountId: "acct-1", fcmToken: "token-b", endpoint: null, ...keys(1) },
    ]);
    expect(await AppChannel.instance.hasDevice("acct-1")).toBe(true);
    // the command's key material leaves the log once it is handled
    const commands = await DatabaseConnector.instance.database
      .select({ payload: eventsTable.payload })
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.AppDeviceRegisterRequested))
      .orderBy(asc(eventsTable.seq));
    expect(commands).toEqual([{ payload: null }, { payload: null }]);
  });

  test("a browser's subscription registers a Web Push device; the same id registered from FCM again leaves no endpoint", async () => {
    await start();
    const endpoint = "https://fcm.googleapis.com/fcm/send/subscription-1";

    expect(
      await (
        await internalRequest(
          "PUT",
          gatewayAccountDevicePath("acct-1", "browser-1"),
          JSON.stringify({ endpoint, ...keys(0) }),
        )
      ).json(),
    ).toEqual({ deviceId: "browser-1" });

    expect(await devices()).toEqual([
      { id: "browser-1", accountId: "acct-1", fcmToken: null, endpoint, ...keys(0) },
    ]);
    expect(await AppChannel.instance.hasDevice("acct-1")).toBe(true);

    expect((await register("acct-1", "browser-1", "token-a", 1)).status).toBe(200);
    expect(await devices()).toEqual([
      { id: "browser-1", accountId: "acct-1", fcmToken: "token-a", endpoint: null, ...keys(1) },
    ]);
  });

  test("an endpoint on another host or scheme is refused with a 400 that says so, before any command", async () => {
    await start();

    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/1",
      "https://example.com/push/1",
      "https://fcm.googleapis.com.example.com/push/1",
      "https://push.apple.com.example.com/push/1",
      "https://127.0.0.1/push/1",
      "not a url",
    ]) {
      const response = await internalRequest(
        "PUT",
        gatewayAccountDevicePath("acct-1", "browser-1"),
        JSON.stringify({ endpoint, ...keys(0) }),
      );

      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toContain("endpoint");
    }

    // each allowed push service
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/1",
      "https://web.push.apple.com/QGuQ",
      "https://updates.push.services.mozilla.com/wpush/v2/1",
    ]) {
      expect(
        (
          await internalRequest(
            "PUT",
            gatewayAccountDevicePath("acct-1", "browser-1"),
            JSON.stringify({ endpoint, ...keys(0) }),
          )
        ).status,
      ).toBe(200);
    }

    expect(
      (
        await DatabaseConnector.instance.database
          .select()
          .from(eventsTable)
          .where(eq(eventsTable.type, EEventType.AppDeviceRegisterRequested))
      ).length,
    ).toBe(3);
  });

  test("an unregister removes the account's device; an unknown id or another account's device is a 404 that changes nothing", async () => {
    await start();
    await register("acct-1", "phone-1", "token-a", 0);
    await register("acct-1", "phone-2", "token-b", 1);

    expect((await unregister("acct-1", "unknown")).status).toBe(404);
    expect((await unregister("acct-2", "phone-1")).status).toBe(404);
    expect((await devices()).map((row) => row.id).sort()).toEqual(["phone-1", "phone-2"]);

    expect(await (await unregister("acct-1", "phone-1")).json()).toEqual({ deviceId: "phone-1" });
    // an account has a device while one is registered
    expect(await AppChannel.instance.hasDevice("acct-1")).toBe(true);
    expect((await unregister("acct-1", "phone-2")).status).toBe(200);

    expect(await devices()).toEqual([]);
    expect(await AppChannel.instance.hasDevice("acct-1")).toBe(false);
  });

  test("unregistering every device of an account removes its devices and leaves another account's", async () => {
    await start();
    await register("acct-1", "phone-1", "token-a", 0);
    await register("acct-1", "phone-2", "token-b", 1);
    await register("acct-2", "phone-3", "token-c", 0);

    const removed = await internalRequest("DELETE", gatewayAccountDevicesPath("acct-1"));

    expect(await removed.json()).toEqual({ deviceIds: ["phone-1", "phone-2"] });
    expect((await devices()).map((row) => row.id)).toEqual(["phone-3"]);
    expect(await AppChannel.instance.hasDevice("acct-1")).toBe(false);
    expect(
      await (await internalRequest("DELETE", gatewayAccountDevicesPath("acct-1"))).json(),
    ).toEqual({ deviceIds: [] });
  });

  test("a register with malformed or off-curve keys, token or id is refused before any command", async () => {
    await start();
    const valid = { fcmToken: "token", ...keys(0) };
    const compressed = Buffer.from(new Uint8Array(65).fill(3)).toString("base64url");
    const offCurve = new Uint8Array(65);
    offCurve[0] = 0x04;

    for (const body of [
      { ...valid, publicKey: Buffer.from(offCurve).toString("base64url") },
      { ...valid, publicKey: Buffer.from(new Uint8Array(33).fill(4)).toString("base64url") },
      { ...valid, publicKey: compressed },
      { ...valid, authSecret: Buffer.from(new Uint8Array(15)).toString("base64url") },
      { ...valid, authSecret: `${valid.authSecret}+` },
      { ...valid, fcmToken: "" },
      { ...valid, fcmToken: "x".repeat(4097) },
      { ...valid, extra: true },
    ]) {
      expect(
        (
          await internalRequest(
            "PUT",
            gatewayAccountDevicePath("acct-1", "phone-1"),
            JSON.stringify(body),
          )
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await internalRequest(
          "PUT",
          gatewayAccountDevicePath("acct-1", "phone.1"),
          JSON.stringify(valid),
        )
      ).status,
    ).toBe(400);

    const commands = await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.AppDeviceRegisterRequested));
    expect(commands).toEqual([]);
  });

  test("the device read model is loaded again after a restart", async () => {
    await start();
    await register("acct-1", "phone-1", "token-a", 0);
    await EventBus.instance.idle();
    await EventBus.instance.stop();
    reset();

    await start();

    expect(await AppChannel.instance.hasDevice("acct-1")).toBe(true);
    expect(await AppChannel.instance.hasDevice("acct-2")).toBe(false);
  });
});

describe("AppChannel presence", () => {
  test("the edge's report is readable while its connection is open, and a dropped connection reads closed for everyone", async () => {
    await start();
    const close = await openEdgeConnection();

    expect(
      await (
        await internalRequest(
          "POST",
          GATEWAY_PRESENCE_PATH,
          JSON.stringify({ accountIds: ["acct-1", "acct-2"] }),
        )
      ).json(),
    ).toEqual({ ok: true });
    expect(AppChannel.instance.hasOpenStream("acct-1")).toBe(true);
    expect(AppChannel.instance.hasOpenStream("acct-2")).toBe(true);

    // a stream closed at the edge
    await internalRequest(
      "POST",
      GATEWAY_PRESENCE_PATH,
      JSON.stringify({ accountIds: ["acct-2"] }),
    );
    expect(AppChannel.instance.hasOpenStream("acct-1")).toBe(false);
    expect(AppChannel.instance.hasOpenStream("acct-2")).toBe(true);

    await close();
    expect(AppChannel.instance.hasOpenStream("acct-2")).toBe(false);

    // a report that arrives with no connection open is not kept
    await internalRequest(
      "POST",
      GATEWAY_PRESENCE_PATH,
      JSON.stringify({ accountIds: ["acct-2"] }),
    );
    expect(AppChannel.instance.hasOpenStream("acct-2")).toBe(false);
  });
});

describe("AppChannel VAPID key", () => {
  const original = Bun.env.BELLACLAW_GATEWAY_PUBLIC_URL;

  afterEach(() => {
    Bun.env.BELLACLAW_GATEWAY_PUBLIC_URL = original;
  });

  test("without a gateway public URL the key read is a 503", async () => {
    delete Bun.env.BELLACLAW_GATEWAY_PUBLIC_URL;
    await start();

    expect((await internalRequest("GET", GATEWAY_VAPID_PUBLIC_KEY_PATH)).status).toBe(503);
  });

  test("the key is created once, kept private to the assistant's file, and the same after a restart", async () => {
    Bun.env.BELLACLAW_GATEWAY_PUBLIC_URL = "https://bella.example";
    await rm(Bun.env.BELLACLAW_VAPID_KEY_PATH ?? "", { force: true });
    await start();

    const first = (await (await internalRequest("GET", GATEWAY_VAPID_PUBLIC_KEY_PATH)).json()) as {
      publicKey: string;
    };
    expect(await isP256PublicKey(first.publicKey)).toBe(true);
    expect((await stat(Bun.env.BELLACLAW_VAPID_KEY_PATH ?? "")).mode & 0o777).toBe(0o600);

    await EventBus.instance.idle();
    await EventBus.instance.stop();
    reset();
    await start();

    expect(await (await internalRequest("GET", GATEWAY_VAPID_PUBLIC_KEY_PATH)).json()).toEqual(
      first,
    );
  });
});
