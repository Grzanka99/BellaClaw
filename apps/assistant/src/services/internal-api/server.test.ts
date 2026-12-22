import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serverUpdateTable } from "@bellaclaw/database";
import { gatewayAccountServerPath, gatewayAccountServerUpdatePath } from "@bellaclaw/shared";
import { restoreEnv } from "../../lib/test-utils/env";
import { AuthorizationService } from "../authorization";
import { DatabaseConnector } from "../database";
import { EventBus } from "../events";
import { IdentityService } from "../identity";
import { ServerUpdate } from "../server-update";
import { setupInternalApi } from ".";
import { internalRequest, resetServices } from "./test-utils";

resetServices([EventBus, IdentityService, AuthorizationService, ServerUpdate]);

const accountId = "acct-1";
const originalToken = Bun.env.BELLACLAW_ACTIVATION_TOKEN;
const originalUpdaterDir = Bun.env.BELLACLAW_UPDATER_DIR;
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-server-"));
  Bun.env.BELLACLAW_ACTIVATION_TOKEN = "open-sesame";
  Bun.env.BELLACLAW_UPDATER_DIR = directory;
  await DatabaseConnector.instance.database.delete(serverUpdateTable);
  setupInternalApi();
  ServerUpdate.instance.setup();
  await IdentityService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  restoreEnv("BELLACLAW_ACTIVATION_TOKEN", originalToken);
  restoreEnv("BELLACLAW_UPDATER_DIR", originalUpdaterDir);
  await rm(directory, { recursive: true, force: true });
});

async function send(method: string, path: string): Promise<[number, unknown]> {
  const response = await internalRequest(method, path);
  return [response.status, await response.json()];
}

test("the app's update asks the updater as the app, keeps its run, and a second press while it runs starts nothing", async () => {
  const [status, started] = await send("POST", gatewayAccountServerUpdatePath(accountId));
  const request = await Bun.file(join(directory, "request.json")).json();

  expect(status).toBe(200);
  expect(started).toEqual({
    canUpdate: true,
    commit: expect.stringMatching(/^[0-9a-f]{7}$/),
    update: {
      runId: request.runId,
      text: "Checking for an update.",
      state: "running",
      outcome: "checking",
      updatedAt: expect.any(Number),
    },
  });
  expect(request).toEqual({ source: "app", runId: expect.any(String) });

  // the updater took the request
  await rm(join(directory, "request.json"));

  expect(await send("POST", gatewayAccountServerUpdatePath(accountId))).toEqual([200, started]);
  expect(await Bun.file(join(directory, "request.json")).exists()).toBe(false);
  expect(await send("GET", gatewayAccountServerPath(accountId))).toEqual([200, started]);
});

test("a run left running for over 30 minutes no longer blocks a new one", async () => {
  await DatabaseConnector.instance.database.insert(serverUpdateTable).values({
    id: 1,
    runId: "run-stale",
    text: "Checking for an update.",
    state: "running",
    outcome: "checking",
    updatedAt: new Date(Date.now() - 31 * 60_000),
  });

  const [status, started] = await send("POST", gatewayAccountServerUpdatePath(accountId));
  const request = await Bun.file(join(directory, "request.json")).json();

  expect(status).toBe(200);
  expect(started).toMatchObject({ update: { runId: request.runId, state: "running" } });
  expect(request.runId).not.toBe("run-stale");
});

test("without the activation token an account sees nothing of the server and may not update it", async () => {
  delete Bun.env.BELLACLAW_ACTIVATION_TOKEN;

  expect(await send("GET", gatewayAccountServerPath(accountId))).toEqual([
    200,
    { canUpdate: false },
  ]);
  expect(await send("POST", gatewayAccountServerUpdatePath(accountId))).toEqual([
    403,
    { error: "Updating requires BELLACLAW_ACTIVATION_TOKEN and an activated account." },
  ]);
  expect(await Bun.file(join(directory, "request.json")).exists()).toBe(false);
});

test("without the updater the app's update fails at once, as !update does", async () => {
  delete Bun.env.BELLACLAW_UPDATER_DIR;

  expect(await send("POST", gatewayAccountServerUpdatePath(accountId))).toEqual([
    200,
    {
      canUpdate: true,
      commit: expect.any(String),
      update: {
        runId: expect.any(String),
        text: "Self-update is unavailable: the server is not running next to its updater.",
        state: "failed",
        outcome: "unavailable",
        updatedAt: expect.any(Number),
      },
    },
  ]);
});
