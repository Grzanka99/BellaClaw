import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EEventType, eventsTable, serverUpdateTable } from "@bellaclaw/database";
import type { TGatewayStreamEvent } from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { AppStream } from "../app-stream";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { Notices } from "../notices";
import { ServerUpdate } from ".";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-server-update-"));
  await resetEventTables();
  await DatabaseConnector.instance.database.delete(serverUpdateTable);
  for (const service of [EventBus, Notices, AppStream, ServerUpdate]) {
    Object.assign(service, { _instance: undefined });
  }
  Notices.instance.setup();
  AppStream.instance.setup();
  ServerUpdate.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  await rm(directory, { recursive: true, force: true });
});

test("an updater line of the app's run becomes the server's update and a stream nudge, and no chat notice", async () => {
  const streamed: TGatewayStreamEvent[] = [];
  const close = AppStream.instance.listen((event) => streamed.push(event));

  await mkdir(join(directory, "notices"));
  await Bun.write(
    join(directory, "notices", "0001.json"),
    JSON.stringify({
      source: "app",
      runId: "run-a",
      text: "Updated to abc1234: next. Down for 9 s.",
      state: "done",
      outcome: "updated to abc1234",
    }),
  );

  try {
    await Notices.instance.deliverUpdaterNotices(directory);
    await EventBus.instance.idle();
  } finally {
    close();
  }

  expect(await readdir(join(directory, "notices"))).toEqual([]);
  expect(await DatabaseConnector.instance.run((db) => ServerUpdate.instance.latest(db))).toEqual({
    runId: "run-a",
    text: "Updated to abc1234: next. Down for 9 s.",
    state: "done",
    outcome: "updated to abc1234",
    updatedAt: expect.any(Number),
  });
  expect(streamed).toEqual([{ type: "server" }]);
  expect(
    await DatabaseConnector.instance.database
      .select()
      .from(eventsTable)
      .where(eq(eventsTable.type, EEventType.NoticeReady)),
  ).toEqual([]);
});
