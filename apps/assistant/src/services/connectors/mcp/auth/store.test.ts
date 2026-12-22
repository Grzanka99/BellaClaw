import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpAuthCredentialStore } from "./store";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "bellaclaw-mcp-store-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

test("keeps the issuer of saved tokens and client information", async () => {
  const path = join(directory, "credentials.json");
  const issuer = "https://auth.example.com/";
  const writer = new McpAuthCredentialStore(path);
  await writer.saveClientInformation("key", { client_id: "client", issuer });
  await writer.saveTokens("key", { access_token: "access", token_type: "Bearer", issuer });

  const reader = new McpAuthCredentialStore(path);

  expect(await reader.clientInformation("key")).toEqual({ client_id: "client", issuer });
  expect(await reader.tokens("key")).toEqual({
    access_token: "access",
    token_type: "Bearer",
    issuer,
  });
});
