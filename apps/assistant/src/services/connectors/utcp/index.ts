import { createLogger, type TOption } from "@bellaclaw/shared";
import "@utcp/http";
import { type ApiKeyAuth, type CallTemplate, UtcpClient, UtcpClientConfigSchema } from "@utcp/sdk";
import { getMcpAuthToken } from "../mcp/auth";
import {
  ConnectorAuthRequiredError,
  ConnectorUrlError,
  type TConnectorAdapter,
  type TConnectorSession,
} from "../types";
import { remoteTool } from "./tools";

const logger = createLogger("UTCP");

// the call template types @utcp/http registers
const HTTP_TEMPLATE_TYPES = ["http", "streamable_http", "sse"];
// LOOPBACK_HOSTNAMES of @utcp/http, which sends plain http only to these hosts
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export const utcpAdapter: TConnectorAdapter = {
  open: async (connector, args) => {
    if (connector.transport.type !== "http") {
      throw new Error(`UTCP connector ${connector.id} needs an http URL`);
    }

    const url = new URL(connector.transport.url);

    if (url.protocol !== "https:" && !LOOPBACK_HOSTS.includes(url.hostname)) {
      throw new ConnectorUrlError(
        `UTCP connector ${connector.id} cannot use this URL: the UTCP SDK allows only https, or http to localhost, 127.0.0.1 or ::1`,
      );
    }

    const controller = new AbortController();
    let signal = controller.signal;

    if (args.signal !== undefined) {
      signal = AbortSignal.any([signal, args.signal]);
    }

    signal.throwIfAborted();
    // the default repository is shared by every client in the process: each session gets its own
    const config = UtcpClientConfigSchema.safeParse({
      tool_repository: { tool_repository_type: "in_memory" },
    });

    if (!config.success) {
      throw new Error("Invalid UTCP client configuration");
    }

    const token = await getMcpAuthToken(args.ownerKey, connector);
    // the name registerManual would give it; it is also the namespace of the manual's variables
    const manualName = connector.id.replace(/[^\w]/g, "_");
    let auth: TOption<ApiKeyAuth>;

    // auth, not headers: the SDK copies a manual's headers into the tools of an OpenAPI document
    if (token !== undefined) {
      auth = {
        auth_type: "api_key",
        api_key: "Bearer $CONNECTOR_TOKEN",
        var_name: "Authorization",
        location: "header",
      };
    }

    const manualTemplate: CallTemplate = {
      name: manualName,
      call_template_type: "http",
      url: url.href,
      allowed_communication_protocols: HTTP_TEMPLATE_TYPES,
      auth,
    };
    const client = await UtcpClient.create(undefined, config.data);

    // NOTE: set after create, which would substitute a "$" in the token itself
    if (token !== undefined) {
      const keys = await client.getRequiredVariablesForManualAndTools({
        name: manualName,
        call_template_type: "http",
        auth,
      });

      for (const key of keys) {
        client.config.variables[key] = token;
      }
    }

    const registered = await client.registerManual(manualTemplate).catch(async (error) => {
      await client.close();
      throw error;
    });

    if (!registered.success) {
      await client.close();

      // only the text after this prefix is the server's
      if (
        registered.errors.some((error) =>
          error.startsWith(`HTTP 401 discovering tools from '${manualName}': `),
        )
      ) {
        throw new ConnectorAuthRequiredError(
          `Connector ${connector.id} needs credentials. Run !connector-auth token ${connector.id} TOKEN in the Bella conversation, not in a plain chat`,
        );
      }

      throw new Error(`UTCP manual registration failed: ${registered.errors.join(", ")}`);
    }

    // tool names are "<manual>.<tool>"
    const prefix = `${manualName}.`;
    const tools = await client.getTools();

    // a variable the operator's environment sets keeps that value; the manual request's own
    // variable is gone, so it cannot shadow a tool's
    if (token !== undefined) {
      client.config.variables = {};

      for (const tool of tools) {
        for (const key of await client.getRequiredVariablesForRegisteredTool(tool.name)) {
          if (!Bun.env[key]) {
            client.config.variables[key] = token;
          }
        }
      }
    }

    // registerManual and getTools take no signal: an abort during them ends the open here
    signal.throwIfAborted();

    let closed = false;
    const session: TConnectorSession = {
      connector,
      tools: tools.map((tool) =>
        remoteTool({ client, connector, signal }, tool, tool.name.slice(prefix.length)),
      ),
      instructions: undefined,
      signal,
      close: async () => {
        if (closed) {
          return;
        }

        closed = true;
        controller.abort(new Error("UTCP session closed"));
        await client.close();
      },
    };
    signal.addEventListener(
      "abort",
      () => {
        void session.close().catch(() => logger.warning("Failed to close UTCP session"));
      },
      { once: true },
    );
    return session;
  },
};
