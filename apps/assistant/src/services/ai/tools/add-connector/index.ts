import { EConnectorKind, EConnectorStatus, EEventType } from "@bellaclaw/database";
import { CONNECTOR_EXISTS } from "@bellaclaw/shared";
import { bool, obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import { CommandRejectedError } from "../../../events";
import type { TEvent } from "../../../events/catalog";
import { defineTool, requireChatId, ToolError } from "../define-tool";
import instructions from "./instructions.xml" with { type: "text" };

export const SAddConnectorArgs = obj({
  id: str({
    pattern: "^[a-z][a-z0-9-]*$",
    description: "Short lowercase id: a letter, then letters, digits or hyphens",
  }),
  kind: oneOf([EConnectorKind.Mcp, EConnectorKind.Utcp], {
    description:
      "The protocol the user named; otherwise one the URL's path names (such as /utcp); otherwise mcp",
  }),
  url: str({
    pattern: "^https?://\\S+$",
    description: "The server's http or https URL, exactly as the user gave it",
  }),
  description: str({
    maxLength: 200,
    pattern: "^[^\\r\\n]*\\S[^\\r\\n]*$",
    description: "One line saying when to use this server",
  }),
  plainChats: opt(
    bool({ description: "true lets the app's plain chats use it; false when omitted" }),
  ),
});

export const addConnector = defineTool({
  name: "add-connector",
  label: "Add connector",
  description:
    "Ask to add an MCP or UTCP server as the user's connector. Nothing contacts it, and it stays unusable, until the user approves it.",
  schema: SAddConnectorArgs,
  instructions,
  mode: "sequential",
  logSafe: [],
  privateErrors: true,
  execute: async (context, args) => {
    const ownerKey = requireChatId(context.ownerKey);
    const plainChats = args.plainChats ?? false;
    let changed: TEvent<EEventType.ConnectorsChanged>;

    try {
      changed = await context.events.request(
        EEventType.ConnectorAddRequested,
        {
          ownerKey,
          id: args.id,
          kind: args.kind,
          url: args.url,
          description: args.description,
          plainChats,
        },
        {
          outcome: EEventType.ConnectorsChanged,
          step: undefined,
          key: ownerKey,
          timeoutMs: undefined,
        },
      );
    } catch (error) {
      if (error instanceof CommandRejectedError && error.errorCode === CONNECTOR_EXISTS) {
        throw new ToolError(
          error.errorCode,
          `${error.message}. Nothing was added; pick another id or call list-connectors`,
        );
      }

      throw error;
    }

    if (changed.payload.connector === null) {
      throw new Error(`Connector ${args.id} is gone`);
    }

    return {
      id: args.id,
      url: args.url,
      status: EConnectorStatus.PendingAdd,
      approvalCommand: `!connector approve ${args.id} ${changed.payload.connector.approvalCode}`,
      rejectCommand: `!connector reject ${args.id}`,
    };
  },
});
