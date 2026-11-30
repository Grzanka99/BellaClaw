import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectorsTable, EConnectorKind, EConnectorStatus } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { DatabaseConnector } from "../../database";
import { storedConnector } from "../config";
import { disconnectMcpAuth, saveMcpAuthToken } from "../mcp/auth";
import { ConnectorAuthRequiredError, type TConnectorSession } from "../types";
import { utcpAdapter } from ".";
import { httpTool, startUtcpFixture } from "./fixtures/server";

const OWNER = "account:owner";
const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

function fixture(options: Parameters<typeof startUtcpFixture>[0]) {
  const server = startUtcpFixture(options);
  cleanups.push(server.stop);
  return server;
}

function setEnv(name: string, value: string) {
  const previous: TOption<string> = Bun.env[name];
  Bun.env[name] = value;
  cleanups.push(() => {
    if (previous === undefined) {
      delete Bun.env[name];
    } else {
      Bun.env[name] = previous;
    }
  });
}

// the connector as an approved row of the owner, with the token saved for it
async function saveToken(id: string, url: string, token: string) {
  const directory = await mkdtemp(join(tmpdir(), "bellaclaw-utcp-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  setEnv("BELLACLAW_CONNECTORS_CONFIG", join(directory, "connectors.json"));
  setEnv("BELLACLAW_MCP_CREDENTIALS_PATH", join(directory, "credentials.json"));
  const database = DatabaseConnector.instance.database;
  await database.delete(connectorsTable);
  cleanups.push(() => database.delete(connectorsTable));
  const now = new Date();
  await database.insert(connectorsTable).values({
    ownerKey: OWNER,
    id,
    kind: EConnectorKind.Utcp,
    url,
    description: "Weather tools",
    plainChats: false,
    status: EConnectorStatus.Active,
    createdAt: now,
    updatedAt: now,
  });
  await saveMcpAuthToken(OWNER, id, token);
}

async function open(url: string, id = "weather"): Promise<TConnectorSession> {
  const connector = storedConnector({
    id,
    kind: EConnectorKind.Utcp,
    url,
    description: "Weather tools",
    plainChats: false,
  });
  const session = await utcpAdapter.open(connector, {
    ownerKey: OWNER,
    connectorId: id,
  });
  cleanups.push(() => session.close());
  return session;
}

function tool(session: TConnectorSession, label: string) {
  const found = session.tools.find((candidate) => candidate.label === label);
  if (found === undefined) {
    throw new Error(`No tool ${label}`);
  }
  return found;
}

describe("UTCP connector", () => {
  test("lists the manual's tools, and a call returns the endpoint's answer", async () => {
    const server = fixture({
      manual: (origin) => ({
        utcp_version: "1.0.0",
        tools: [httpTool("weather", `${origin}/weather`)],
      }),
    });
    const session = await open(server.url);

    expect(session.tools.map((candidate) => candidate.label)).toEqual(["weather"]);
    const result = await tool(session, "weather").execute("call", { city: "Paris" });
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ city: "Paris", temperature: 21 }) },
    ]);
  });

  test("a streamable HTTP tool answering plain text returns that text", async () => {
    const server = fixture({
      manual: (origin) => ({
        utcp_version: "1.0.0",
        tools: [httpTool("summary", `${origin}/text`, { call_template_type: "streamable_http" })],
      }),
    });
    const session = await open(server.url);

    const result = await tool(session, "summary").execute("call", {});
    expect(result.content).toEqual([{ type: "text", text: "Sunny in Oslo" }]);
  });

  test("caps a tool's result at 1 MiB", async () => {
    const server = fixture({
      manual: (origin) => ({ utcp_version: "1.0.0", tools: [httpTool("big", `${origin}/big`)] }),
    });
    const session = await open(server.url);

    await expect(tool(session, "big").execute("call", {})).rejects.toThrow(
      "UTCP result exceeds 1 MiB",
    );
  });

  test("sends the saved token with the manual request and to the tools that declare it", async () => {
    const id = "my-weather";
    const token = "a$1b$CONNECTOR_TOKEN";
    const server = fixture({
      token,
      manual: (origin) => ({
        utcp_version: "1.0.0",
        tools: [
          httpTool("private", `${origin}/private`, {
            auth: {
              auth_type: "api_key",
              // biome-ignore lint/suspicious/noTemplateCurlyInString: a UTCP variable
              api_key: "Bearer ${CONNECTOR_TOKEN}",
              var_name: "Authorization",
              location: "header",
            },
          }),
        ],
      }),
    });
    await saveToken(id, server.url, token);

    const session = await open(server.url, id);
    const result = await tool(session, "private").execute("call", {});
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify({ secret: "open" }) }]);

    // the operator's variable wins over the saved token
    setEnv("my__weather_CONNECTOR_TOKEN", "operator");
    const configured = await open(server.url, id);
    await expect(tool(configured, "private").execute("call", {})).rejects.toThrow("HTTP 401");
  });

  test("asks for a token when the server answers 401, without or with a rejected token", async () => {
    const server = fixture({
      token: "right",
      manual: () => ({ utcp_version: "1.0.0", tools: [] }),
    });
    await saveToken("weather", server.url, "wrong");
    const required = new ConnectorAuthRequiredError(
      "Connector weather needs credentials. Run !connector-auth token weather TOKEN in the Bella conversation, not in a plain chat",
    );

    await expect(open(server.url)).rejects.toThrow(required);

    await disconnectMcpAuth(OWNER, "weather");
    await expect(open(server.url)).rejects.toBeInstanceOf(ConnectorAuthRequiredError);
  });
});
