import { EConnectorKind, EConnectorStatus, EEventType } from "@bellaclaw/database";
import {
  COMMAND_CATALOG,
  CONNECTOR_CODE_MISMATCH,
  CONNECTOR_NOT_FOUND,
  CONNECTOR_NOT_PENDING,
  type TCommandTone,
  type TOption,
} from "@bellaclaw/shared";
import { approvalCode, ConnectorService, type TConnectorProbe } from "../connectors";
import { ConnectorUrlError } from "../connectors/types";
import { CommandRejectedError } from "../events";
import type { TEvent } from "../events/catalog";
import type { TCommand, TCommandReply } from "./types";

const USAGE =
  "Usage: !connector list | !connector approve CONNECTOR CODE | !connector reject CONNECTOR | !connector plain CONNECTOR on|off";

const SERVER_NAMES: Record<EConnectorKind, string> = {
  [EConnectorKind.Mcp]: "an MCP server",
  [EConnectorKind.Utcp]: "a UTCP server",
};

const STATUS_TEXT: Record<EConnectorStatus, string> = {
  [EConnectorStatus.PendingAdd]: "waiting for approval to add",
  [EConnectorStatus.Active]: "active",
  [EConnectorStatus.PendingRemoval]: "waiting for approval to remove",
};

const STATUS_TONE: Record<EConnectorStatus, TCommandTone> = {
  [EConnectorStatus.PendingAdd]: "warning",
  [EConnectorStatus.Active]: "good",
  [EConnectorStatus.PendingRemoval]: "warning",
};

function codeMismatch(id: string, code: string): TCommandReply {
  return {
    text: `Code ${code} does not match connector ${id}. Check its code with !connector list.`,
    state: "failed",
    outcome: "code mismatch",
  };
}

// NOTE: the only way to approve or reject a connector change or open a connector to plain chats;
// only the user's own chat message runs it
export const connectorCommand: TCommand = {
  entry: COMMAND_CATALOG.connector,
  handler: async (chatId, args, ctx) => {
    const [action, id, value, extra] = args.trim().split(/\s+/);

    if (action === "list" && id === undefined) {
      const rows = await ConnectorService.instance.listStored(chatId);

      if (rows.length === 0) {
        return { text: "You have no added connectors.", state: "done", outcome: "no connectors" };
      }

      const text = rows
        .map((row) => {
          let access = "";

          if (row.plainChats) {
            access = ", open to plain chats";
          }

          if (row.status !== EConnectorStatus.Active) {
            access = `${access}, code ${approvalCode(row)}`;
          }

          return `- ${row.id} (${row.kind}, ${STATUS_TEXT[row.status]}${access}): ${row.url} — ${row.description}`;
        })
        .join("\n");

      return {
        text,
        state: "done",
        outcome: `${rows.length} connectors`,
        rows: rows.map((row) => {
          let detail = row.url;

          // a pending row shows all the code names, for the user to check before approving
          if (row.status !== EConnectorStatus.Active) {
            let access = "closed to plain chats";

            if (row.plainChats) {
              access = "open to plain chats";
            }

            detail = `${row.url} (${row.kind}, ${access}, code ${approvalCode(row)})`;
          }

          return {
            title: row.id,
            status: { label: STATUS_TEXT[row.status], tone: STATUS_TONE[row.status] },
            detail,
          };
        }),
      };
    }

    if (
      action === "plain" &&
      id !== undefined &&
      (value === "on" || value === "off") &&
      extra === undefined
    ) {
      try {
        await ctx.request(
          EEventType.ConnectorUpdateRequested,
          { ownerKey: chatId, id, description: undefined, plainChats: value === "on" },
          {
            outcome: EEventType.ConnectorsChanged,
            step: undefined,
            key: chatId,
            timeoutMs: undefined,
          },
        );
      } catch (error) {
        if (error instanceof CommandRejectedError && error.errorCode === CONNECTOR_NOT_FOUND) {
          return { text: `You have no connector ${id}.`, state: "failed", outcome: "not found" };
        }

        return {
          text: `Connector plain failed: ${String(error)}`,
          state: "failed",
          outcome: "failed",
        };
      }

      if (value === "on") {
        return {
          text: `Connector ${id} is open to plain chats.`,
          state: "done",
          outcome: `${id} open`,
        };
      }

      return {
        text: `Connector ${id} is closed to plain chats.`,
        state: "done",
        outcome: `${id} closed`,
      };
    }

    const approving = action === "approve" && value !== undefined;
    const rejecting = action === "reject" && value === undefined;

    if ((!approving && !rejecting) || id === undefined || extra !== undefined) {
      return { text: USAGE, state: "failed", outcome: "usage" };
    }

    let probe: TOption<TConnectorProbe>;

    // the server is contacted only once the user approves the add, at the URL the code names
    if (action === "approve" && value !== undefined) {
      const row = (await ConnectorService.instance.listStored(chatId)).find(
        (stored) => stored.id === id,
      );

      if (row !== undefined && row.status === EConnectorStatus.PendingAdd) {
        if (value !== approvalCode(row)) {
          return codeMismatch(id, value);
        }

        try {
          probe = await ConnectorService.instance.probe(chatId, row);
        } catch (error) {
          // our own text, naming no server-supplied detail
          let reason = `Could not connect to ${row.url} as ${SERVER_NAMES[row.kind]}`;

          if (error instanceof ConnectorUrlError) {
            reason = error.message;
          }

          return {
            text: `${reason}. Connector ${id} stays waiting; drop it with !connector reject ${id}.`,
            state: "failed",
            outcome: "unreachable",
          };
        }
      }
    }

    let changed: TEvent<EEventType.ConnectorsChanged>;

    try {
      changed = await ctx.request(
        EEventType.ConnectorResolveRequested,
        { ownerKey: chatId, id, decision: action, code: value },
        {
          outcome: EEventType.ConnectorsChanged,
          step: undefined,
          key: chatId,
          timeoutMs: undefined,
        },
      );
    } catch (error) {
      if (error instanceof CommandRejectedError && error.errorCode === CONNECTOR_NOT_FOUND) {
        return { text: `You have no connector ${id}.`, state: "failed", outcome: "not found" };
      }

      if (
        error instanceof CommandRejectedError &&
        error.errorCode === CONNECTOR_CODE_MISMATCH &&
        value !== undefined
      ) {
        return codeMismatch(id, value);
      }

      if (error instanceof CommandRejectedError && error.errorCode === CONNECTOR_NOT_PENDING) {
        return {
          text: `Connector ${id} has nothing waiting for approval.`,
          state: "failed",
          outcome: "nothing pending",
        };
      }

      return {
        text: `Connector ${action} failed: ${String(error)}`,
        state: "failed",
        outcome: "failed",
      };
    }

    // approving an add or rejecting a removal leaves the connector; the other two delete it
    const connector = changed.payload.connector;

    if (action === "approve" && connector !== null) {
      let text = `Connector ${id} is active: ${connector.url}`;

      if (probe !== undefined && probe.status === "ready") {
        text = `Connector ${id} is active with ${probe.toolCount} tools: ${connector.url}`;
      }

      // the user saves credentials with one of these commands; OAuth sign-in is MCP's
      if (probe !== undefined && probe.status === "auth_required") {
        text = `${text}. It needs your credentials: send !connector-auth token ${id} TOKEN with your token`;

        if (connector.kind === EConnectorKind.Mcp) {
          text = `${text}, or !connector-auth connect ${id} to sign in`;
        }
      }

      return { text, state: "done", outcome: `${id} active` };
    }

    if (action === "approve") {
      return { text: `Connector ${id} is removed.`, state: "done", outcome: `${id} removed` };
    }

    if (connector === null) {
      return {
        text: `The request to add connector ${id} was dropped.`,
        state: "done",
        outcome: `${id} dropped`,
      };
    }

    return { text: `Connector ${id} stays.`, state: "done", outcome: `${id} stays` };
  },
};
