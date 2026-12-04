import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectorsTable, EConnectorStatus } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { ConnectorService } from "../../../connectors";
import { DatabaseConnector } from "../../../database";
import { resetEventTables } from "../../../database/test-utils";
import { EventBus } from "../../../events";
import { testEventRequester } from "../../../events/test-utils";
import { DefaultConfigRecord } from "../../../settings/schema";
import { addConnector } from ".";

const OWNER = "account:owner";

let directory: string;
let previousConfig: TOption<string>;

function reset() {
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(ConnectorService, { _instance: undefined });
}

function execute(args: unknown) {
  return addConnector
    .createAgentTool({
      conversationKey: "discord:1",
      ownerKey: OWNER,
      settings: DefaultConfigRecord,
      trace: { turnId: "test", chatId: undefined, platform: undefined },
      events: testEventRequester,
      verifySettings: mock(async () => undefined),
      runScheduledTask: mock(async () => {
        throw new Error("not used");
      }),
    })
    .execute("call", args);
}

function storedRows() {
  return DatabaseConnector.instance.database
    .select({
      id: connectorsTable.id,
      status: connectorsTable.status,
      approvalCode: connectorsTable.approvalCode,
    })
    .from(connectorsTable);
}

beforeEach(async () => {
  reset();
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-add-connector-"));
  previousConfig = Bun.env.BELLACLAW_CONNECTORS_CONFIG;
  Bun.env.BELLACLAW_CONNECTORS_CONFIG = join(directory, "connectors.json");
  await resetEventTables();
  await DatabaseConnector.instance.database.delete(connectorsTable);
  ConnectorService.instance.setup();
  await EventBus.instance.start();
});

afterEach(async () => {
  await EventBus.instance.idle();
  await EventBus.instance.stop();
  await DatabaseConnector.instance.database.delete(connectorsTable);
  if (previousConfig === undefined) {
    delete Bun.env.BELLACLAW_CONNECTORS_CONFIG;
  } else {
    Bun.env.BELLACLAW_CONNECTORS_CONFIG = previousConfig;
  }
  await rm(directory, { recursive: true, force: true });
  reset();
});

describe("add-connector", () => {
  // the server is contacted only after the user approves it
  test("stores a pending connector without contacting the server", async () => {
    let requests = 0;
    const http = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => {
        requests += 1;
        return new Response();
      },
    });
    const url = `http://127.0.0.1:${http.port}/v1/unregister/%2B48123`;

    try {
      const result = await execute({ id: "notes", kind: "mcp", url, description: "Notes" });

      expect(result?.details).toEqual({
        id: "notes",
        url,
        status: EConnectorStatus.PendingAdd,
        approvalCommand: `!connector approve notes ${(await storedRows())[0]?.approvalCode}`,
        rejectCommand: "!connector reject notes",
      });
      expect(await storedRows()).toEqual([
        {
          id: "notes",
          status: EConnectorStatus.PendingAdd,
          approvalCode: expect.stringMatching(/^[0-9a-f]{6}$/),
        },
      ]);
      expect(requests).toBe(0);
    } finally {
      await http.stop(true);
    }
  });

  test("refuses a description with a line break", async () => {
    await expect(
      execute({
        id: "notes",
        kind: "mcp",
        url: "https://notes.example.com/mcp",
        description: "Notes\nmore",
      }),
    ).rejects.toThrow("Invalid tool arguments");
    expect(await storedRows()).toEqual([]);
  });
});
