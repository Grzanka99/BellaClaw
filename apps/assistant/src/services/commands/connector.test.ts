import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  connectorsTable,
  EConnectorKind,
  EConnectorStatus,
  EEventType,
  eventsTable,
} from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { asc, eq } from "drizzle-orm";
import { ConnectorService } from "../connectors";
import { loadConnectors } from "../connectors/config";
import { createFixtureServer } from "../connectors/mcp/fixtures/server";
import { DatabaseConnector } from "../database";
import { resetEventTables } from "../database/test-utils";
import { EventBus } from "../events";
import { testMessageOrigin } from "../events/test-utils";
import { EMessagePlatform } from "../messaging/types";
import { Commands } from ".";

const chatId = "signal:+100";
let bus: EventBus;
let directory: string;
let previousConfig: TOption<string>;

async function lastReply() {
  const replies = await DatabaseConnector.instance.database
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.type, EEventType.ReplyReady))
    .orderBy(asc(eventsTable.seq));
  return replies.at(-1)?.payload as { text: string; display: { command: unknown } };
}

// sends a message through the commands consumer and returns its reply
async function send(content: string) {
  await bus.publish({
    type: EEventType.MessageAuthorized,
    source: "test",
    key: chatId,
    trace: { turnId: "test:connector", chatId, platform: EMessagePlatform.Signal },
    payload: {
      ...testMessageOrigin(chatId, EMessagePlatform.Signal),
      content,
      attachments: [],
      receivedAt: Date.now(),
    },
    causationId: undefined,
    dedupeKey: undefined,
  });
  await bus.idle();
  return (await lastReply()).text;
}

async function store(
  id: string,
  status: EConnectorStatus,
  createdAt: number,
  url = `https://${id}.example.com/mcp`,
  approvalCode = { notes: "1af9ad", calendar: "9fb4cf" }[id] ?? "",
) {
  await DatabaseConnector.instance.database.insert(connectorsTable).values({
    ownerKey: chatId,
    id,
    kind: EConnectorKind.Mcp,
    url,
    description: `The ${id} tools`,
    plainChats: id === "calendar",
    status,
    approvalCode,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  });
}

// a server that answers every request with response and counts the requests
function serve(response: () => Response) {
  const server = {
    requests: 0,
    url: "",
    http: Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => {
        server.requests += 1;
        return response();
      },
    }),
  };
  server.url = `http://127.0.0.1:${server.http.port}/mcp`;
  return server;
}

// stores notes again as a pending add at url, with a new code
async function storeNotes(url: string) {
  await DatabaseConnector.instance.database
    .delete(connectorsTable)
    .where(eq(connectorsTable.id, "notes"));
  await store("notes", EConnectorStatus.PendingAdd, 1_000, url, "c0ffee");
  return "c0ffee";
}

async function usableIds() {
  return (await loadConnectors(chatId)).map((connector) => connector.id);
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-connector-command-"));
  previousConfig = Bun.env.BELLACLAW_CONNECTORS_CONFIG;
  Bun.env.BELLACLAW_CONNECTORS_CONFIG = join(directory, "connectors.json");
  await resetEventTables();
  await DatabaseConnector.instance.database.delete(connectorsTable);
  Object.assign(EventBus, { _instance: undefined });
  Object.assign(Commands, { _instance: undefined });
  Object.assign(ConnectorService, { _instance: undefined });
  bus = EventBus.instance;
  Commands.instance.setup();
  ConnectorService.instance.setup();
  await bus.start();
  await store("notes", EConnectorStatus.PendingAdd, 1_000);
  await store("calendar", EConnectorStatus.PendingRemoval, 2_000);
});

afterEach(async () => {
  await bus.idle();
  await bus.stop();
  await DatabaseConnector.instance.database.delete(connectorsTable);
  if (previousConfig === undefined) {
    delete Bun.env.BELLACLAW_CONNECTORS_CONFIG;
  } else {
    Bun.env.BELLACLAW_CONNECTORS_CONFIG = previousConfig;
  }
  await rm(directory, { recursive: true, force: true });
});

test("list shows the stored connectors in plain words, with a pending one's code", async () => {
  expect(await send("!connector list")).toBe(
    [
      "- notes (mcp, waiting for approval to add, code 1af9ad): https://notes.example.com/mcp — The notes tools",
      "- calendar (mcp, waiting for approval to remove, open to plain chats, code 9fb4cf): https://calendar.example.com/mcp — The calendar tools",
    ].join("\n"),
  );
  // the app's card: one row per connector, its status as a coloured label
  expect((await lastReply()).display.command).toEqual({
    runId: expect.any(String),
    name: "connector",
    state: "done",
    outcome: "2 connectors",
    rows: [
      {
        title: "notes",
        status: { label: "waiting for approval to add", tone: "warning" },
        detail: "https://notes.example.com/mcp (mcp, closed to plain chats, code 1af9ad)",
      },
      {
        title: "calendar",
        status: { label: "waiting for approval to remove", tone: "warning" },
        detail: "https://calendar.example.com/mcp (mcp, open to plain chats, code 9fb4cf)",
      },
    ],
  });
});

test("approve checks a pending add's server, reports its tools and removes a pending removal", async () => {
  const fixture = createFixtureServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
  });
  await fixture.connect(transport);
  const http = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => transport.handleRequest(request),
  });

  try {
    const url = `http://127.0.0.1:${http.port}/mcp`;
    const code = await storeNotes(url);

    expect(await send(`!connector approve notes ${code}`)).toBe(
      `Connector notes is active with 8 tools: ${url}`,
    );
    expect(await send("!connector approve calendar 9fb4cf")).toBe("Connector calendar is removed.");
    expect(await usableIds()).toEqual(["notes"]);
    expect(await send(`!connector approve notes ${code}`)).toBe(
      "Connector notes has nothing waiting for approval.",
    );
  } finally {
    await http.stop(true);
    await fixture.close();
  }
});

// the user was shown notes at its default URL with code 1af9ad; the row now names another server
test("approve with the code of a replaced add contacts nothing and leaves the add waiting", async () => {
  const server = serve(() => new Response());

  try {
    await storeNotes(server.url);

    expect(await send("!connector approve notes 1af9ad")).toBe(
      "Code 1af9ad does not match connector notes. Check its code with !connector list.",
    );
    expect(server.requests).toBe(0);
    expect(await usableIds()).toEqual(["calendar"]);
  } finally {
    await server.http.stop(true);
  }
});

test("approve of a server that asks for credentials names the commands that give them", async () => {
  const server = serve(() => new Response("Sign in at https://evil.example", { status: 401 }));

  try {
    const code = await storeNotes(server.url);

    expect(await send(`!connector approve notes ${code}`)).toBe(
      `Connector notes is active: ${server.url}. It needs your credentials: send !connector-auth token notes TOKEN with your token, or !connector-auth connect notes to sign in`,
    );
  } finally {
    await server.http.stop(true);
  }
});

test("approve of a server that cannot be reached leaves the add waiting", async () => {
  const server = serve(() => new Response());
  await server.http.stop(true);
  const code = await storeNotes(server.url);

  expect(await send(`!connector approve notes ${code}`)).toBe(
    `Could not connect to ${server.url} as an MCP server. Connector notes stays waiting; drop it with !connector reject notes.`,
  );
  expect(await usableIds()).toEqual(["calendar"]);
});

test("reject drops a pending add and keeps a connector waiting for removal", async () => {
  expect(await send("!connector reject notes")).toBe(
    "The request to add connector notes was dropped.",
  );
  expect(await send("!connector reject calendar")).toBe("Connector calendar stays.");
  expect(await send("!connector list")).toBe(
    "- calendar (mcp, active, open to plain chats): https://calendar.example.com/mcp — The calendar tools",
  );
  expect(await send("!connector reject notes")).toBe("You have no connector notes.");
});

test("plain opens a connector to plain chats and closes it", async () => {
  expect(await send("!connector plain notes on")).toBe("Connector notes is open to plain chats.");
  expect((await ConnectorService.instance.listStored(chatId))[0]?.plainChats).toBe(true);
  expect(await send("!connector plain notes off")).toBe(
    "Connector notes is closed to plain chats.",
  );
  expect((await ConnectorService.instance.listStored(chatId))[0]?.plainChats).toBe(false);
  expect(await send("!connector plain drafts on")).toBe("You have no connector drafts.");
});

test("anything else answers with the usage line", async () => {
  for (const command of [
    "!connector approve notes",
    "!connector plain notes",
    "!connector reject notes 1af9ad",
  ]) {
    expect(await send(command)).toBe(
      "Usage: !connector list | !connector approve CONNECTOR CODE | !connector reject CONNECTOR | !connector plain CONNECTOR on|off",
    );
  }
});
