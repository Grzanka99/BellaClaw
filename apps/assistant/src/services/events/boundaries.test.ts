import { beforeEach, describe, expect, test } from "bun:test";
import { join, relative, resolve } from "node:path";
import { EEventType } from "@bellaclaw/database";
import { Glob } from "bun";
import { setupAiAuth } from "../ai/auth";
import { AppChannel } from "../app";
import { AppStream } from "../app-stream";
import { AuthorizationService } from "../authorization";
import { AutomationService } from "../automation";
import { CalendarService } from "../calendar";
import { Commands } from "../commands";
import { ConnectorService } from "../connectors";
import { setupMcpAuth } from "../connectors/mcp/auth";
import { ContactsService } from "../contacts";
import { CronScheduler } from "../cron";
import { EmailService } from "../email";
import { IdentityService } from "../identity";
import { setupInternalApi } from "../internal-api";
import { ListsService } from "../lists";
import { Memory } from "../memory";
import { FactDistiller } from "../memory/distill";
import { MessageHandler } from "../message-handler";
import { MessagingAdapter } from "../messaging";
import { Notices } from "../notices";
import { ResearchService } from "../research";
import { ScheduledDelivery } from "../scheduling/delivery";
import { ServerUpdate } from "../server-update";
import { SettingsService } from "../settings";
import { EEventKind, EVENT_KINDS } from "./catalog";
import { ESubscriptionMode, EventBus } from "./index";

const SERVICES = resolve(import.meta.dir, "..");

// Infrastructure every service may use (section 9): the database, the logger, the bus, and the
// cached settings read model.
const INFRASTRUCTURE = new Set(["app-logger", "database", "events", "settings"]);

// Value imports across services that change no state. Key: `<service> -> <module>`.
const ALLOWED: Record<string, string> = {
  "ai -> authorization": "listAuthorizedChatIds, a cached read model",
  "ai -> automation": "reads that prepare a command (resolveNames, get, list); constants",
  "ai -> automation/runner": "dryRunSavedAutomation for previews; run-mode enum and timeout",
  "ai -> calendar": "read tools",
  "ai -> calendar/recurrence": "pure helper",
  "ai -> commands": "formatCommandList, a pure helper for instructions",
  "ai -> conversation":
    "ConversationStore.listAgents, findAgent and load reads: the owner's other agents in Main's prompt; an asked assistant's block, model and history; the assistant update-assistant finds",
  "ai -> conversation/compaction": "compactConversation, the stateless compaction engine",
  "ai -> cron": "CronScheduler.get and list reads; preview dry runs",
  "ai -> embedding": "driver",
  "ai -> email":
    "EmailService reads: the owner's mailbox and email contacts in the prompts of the Email specialist and the email task; listMail, searchMail and readMail, the mail tools' reads of the mailbox; MailError and its codes",
  "ai -> connectors": "ConnectorService.open: live sockets; listStored reads",
  "ai -> connectors/config": "connector config reads",
  "ai -> connectors/runs": "ConnectorRunRegistry: live abort controllers and resolvers",
  "ai -> connectors/mcp/sampling": "pure request and result mappers",
  "ai -> memory": "Memory.searchFacts and promptFacts reads; request timeout and error constants",
  "ai -> identity":
    "IdentityService.resolve and conversationKeyOf, a cached read model; accountIdOf and isAgentConversation, pure functions",
  "ai -> lists": "ListsService.list read",
  "ai -> research": "ResearchService.running, a read for Main's prompt",
  "ai -> contacts":
    "ContactsService.list reads: the owner's contacts in the prompt, a reminder's recipient",
  "ai -> scheduling/cron-automations": "preview dry runs",
  "automation -> ai/tools/automation-summary": "pure mapper",
  "commands -> ai/auth": "status reads",
  "commands -> authorization": "listAuthorizedChatIds, a cached read model",
  "commands -> identity":
    "IdentityService.addressKey, a pure function, and conversationKeyOf, a cached read model",
  "commands -> message-handler":
    "MessageHandler.stop: a running turn's abort controller, live state an event cannot carry",
  "commands -> connectors":
    "status reads: lists a connector's prompts and the owner's stored connectors; probe, one credential-free open of an add the user approves",
  "commands -> messaging": "deleteAttachment: a driver call, no stored state",
  "commands -> connectors/mcp/auth": "status read",
  "commands -> connectors/config": "connector config reads",
  "app -> conversation": "ConversationStore.findMessage read: the text of the row a push carries",
  "app -> identity": "IdentityService.accountIdOf, a pure function",
  "app -> messaging": "registerAttachmentStore: boot wiring of the app's files, no stored state",
  "app-stream -> identity":
    "IdentityService.resolve, a cached read model, and accountIdOf, a pure function",
  "authorization -> identity": "IdentityService.resolve, a cached read model",
  "cron -> identity": "IdentityService.resolve for a fire's trace, a cached read model",
  "conversation -> ai/instructions/compaction.xml": "prompt text",
  "conversation -> ai/llm": "driver helper",
  "discord -> messaging": "registerTransport: boot wiring of the driver, no stored state",
  "discord -> messaging/chat-key": "pure functions",
  "discord -> identity": "IdentityService.resolve for a message's trace, a cached read model",
  "identity -> messaging/chat-key": "pure functions",
  "email -> ai/agent-harness": "runEmailTask, the stateless engine",
  "email -> identity": "IdentityService.resolve, a cached read model: the owner's main chat",
  "events -> automation/runner": "enums the catalog payloads use",
  "events -> ai/model-preferences": "the effort enum the catalog payloads use",
  "internal-api -> ai/auth": "findAiLoginProblem, a read of a provider's login state",
  "internal-api -> ai/llm": "driver",
  "internal-api -> authorization":
    "matchesActivationToken and isActivated, reads of the configured code and the authorized chats",
  "internal-api -> ai/model-preferences": "pure helpers",
  "internal-api -> ai/providers/registry": "driver: the model catalog",
  "internal-api -> ai/tools/get-settings": "resolveAiProvider, a pure helper",
  "internal-api -> ai/tools/update-settings/ai-settings":
    "checks and verification that prepare the settings command",
  "internal-api -> identity": "IdentityService.link, account and addressKey, a cached read model",
  "internal-api -> app-stream": "AppStream.listen: live listeners an event cannot carry",
  "internal-api -> app":
    "AppChannel.store, open and findAttachments: an upload's bytes, which no event may carry, go to the App channel's store; reads of it. openEdgeConnection and reportPresence: the edge's presence, live state an event cannot carry. listDeviceIds, a cached read model that prepares the unregister commands",
  "internal-api -> messaging/chat-key": "pure functions",
  "internal-api -> contacts": "ContactsService.list read: the account's contacts as mentions",
  "internal-api -> server-update": "ServerUpdate.latest read: the server's update for the app",
  "internal-api -> cron":
    "CronScheduler.get read: the due reminder an app action names, which prepares its command",
  "connectors -> ai/llm": "driver helper",
  "connectors -> identity": "IdentityService.resolve for a connection's trace, a cached read model",
  "memory -> ai/llm": "driver",
  "memory -> conversation": "ConversationStore.findChatIds read",
  "memory -> embedding": "driver",
  "memory -> identity": "IdentityService.resolve, a cached read model",
  "message-handler -> ai/agent-harness":
    "runMain, runPlain and compactConversation, the stateless engine",
  "message-handler -> ai/agent-harness/steering":
    "TurnSteering: the live handoff of messages sent while a turn runs, state no event carries",
  "message-handler -> ai/llm": "driver: the Utility call that writes a plain chat's title",
  "message-handler -> app-stream":
    "AppStream.step: a reply turn's live steps to the open streams, ephemeral UI no event carries",
  "message-handler -> ai/providers/registry":
    "checkAiModelChoice: the model catalog, a plain chat's or an agent's model for its turn",
  "message-handler -> conversation": "the same component: Conversation's handler and its store",
  "message-handler -> identity":
    "IdentityService.linkedAccount and waitWhileLinking, a cached read model; plainConversationKey, agentConversationKey, isPlainConversation, isAgentConversation and accountIdOf, pure functions",
  "message-handler -> messaging":
    "fetchAttachment and deleteAttachment: driver calls, no stored state",
  "messaging -> identity":
    "IdentityService.resolve, a cached read model, and accountIdOf, a pure function",
  "messaging -> app": "AppChannel.hasDevice, a cached read model: the app is the main channel",
  "notices -> authorization": "listAuthorizedChatIds, a cached read model",
  "notices -> identity": "listNoticeRecipients and account, a cached read model",
  "notices -> app":
    "AppChannel.listDeviceAccounts, a cached read model: an account with a device hears global notices",
  "research -> ai/agent-harness": "runResearch, the stateless engine",
  "research -> identity": "IdentityService.resolve, a cached read model",
  "scheduling -> ai/agent-harness": "runScheduledTask, the stateless engine",
  "scheduling -> ai/instructions/base-system.xml": "prompt text",
  "scheduling -> ai/instructions/platform": "pure prompt helper",
  "scheduling -> ai/instructions/read-xml-and-inject-config": "pure prompt helper",
  "scheduling -> ai/llm": "driver",
  "scheduling -> automation": "getByIds read; failure limit constant",
  "scheduling -> automation/runner": "run-mode and outcome enums, timeout constant",
  "scheduling -> conversation":
    "ConversationStore.findAgent read: a job set in an agent's chat delivers there as that agent",
  "scheduling -> identity": "IdentityService.resolve and waitWhileLinking, a cached read model",
  "settings -> ai/model-preferences": "pure helpers",
  "settings -> ai/instructions/inject-config": "injectConfig, the prompt builder's pure resolver",
  "signal -> messaging": "registerTransport: boot wiring of the driver, no stored state",
  "signal -> identity": "IdentityService.resolve, a cached read model",
  "signal -> messaging/chat-key": "pure functions",
};

// Who may wait on whom through request() or waitFor() (section 6). A cycle would hang a lane
// until the timeout.
const ALLOWED_WAITS: Record<string, string[]> = {
  // a turn of an address is held on its own lane while the address or its account is being linked
  conversation: [
    "cron",
    "automations",
    "settings",
    "memory",
    "calendar",
    "ai-auth",
    "identity",
    "lists",
    "connectors",
    "contacts",
    // start-research and cancel-research, inside a chat turn
    "research",
    // create-assistant and update-assistant, inside a chat turn
    "conversation-agent",
    // set-up-email, send-email, reply-email and update-email-contact, inside a chat turn
    "email",
  ],
  // a scheduled task's search-memory tool refreshes the facts first; a cron fire is held while
  // its address or account is being linked
  scheduling: ["automations", "memory", "identity"],
  // !stop cancels the chat's research run when no turn is running
  // !email-auth saves the mailbox's password
  commands: ["mcp-auth", "ai-auth", "calendar", "connectors", "contacts", "research", "email"],
  "ai-auth": ["settings"],
  // a mail's task run: its sends, and the commands of the specialists it delegates to
  "email-task": ["email", "calendar", "memory", "cron", "lists"],
  // a message held while its address or account is being linked
  authorization: ["identity"],
  // an HTTP request, on no lane: it awaits the outcome through live subscriptions
  "internal-api": [
    "settings",
    "conversation",
    "conversation-agent",
    "identity",
    "app",
    "lists",
    "research",
    "server-update",
    "cron",
    "memory",
  ],
};

const STATIC_IMPORT =
  /^(?:import|export)\s+(type\s+)?(\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+(?:\s*,\s*\{[^}]*\})?)\s+from\s+["']([^"']+)["']/gm;
const SIDE_EFFECT_IMPORT = /^import\s+["']([^"']+)["']/gm;
const DYNAMIC_IMPORT = /import\(\s*["']([^"']+)["']\s*\)/g;

type TImport = { file: string; specifier: string; typeOnly: boolean };

function scanImports(file: string, source: string): TImport[] {
  const imports: TImport[] = [];

  for (const match of source.matchAll(STATIC_IMPORT)) {
    const clause = match[2] ?? "";
    let typeOnly = match[1] !== undefined;

    if (!typeOnly && clause.startsWith("{")) {
      const names = clause
        .slice(1, -1)
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name.length > 0);
      typeOnly = names.length > 0 && names.every((name) => name.startsWith("type "));
    }

    imports.push({ file, specifier: match[3] ?? "", typeOnly });
  }

  for (const match of [
    ...source.matchAll(SIDE_EFFECT_IMPORT),
    ...source.matchAll(DYNAMIC_IMPORT),
  ]) {
    imports.push({ file, specifier: match[1] ?? "", typeOnly: false });
  }

  return imports;
}

async function crossServiceImports() {
  const found: { from: string; target: string; file: string }[] = [];

  for await (const file of new Glob("**/*.ts").scan(SERVICES)) {
    if (file.endsWith(".test.ts") || file.endsWith("test-utils.ts") || file.includes("fixtures/")) {
      continue;
    }

    const from = file.split("/")[0] ?? "";
    const source = await Bun.file(join(SERVICES, file)).text();

    for (const imported of scanImports(file, source)) {
      if (imported.typeOnly || !imported.specifier.startsWith(".")) {
        continue;
      }

      const target = relative(SERVICES, resolve(SERVICES, file, "..", imported.specifier))
        .replace(/\.ts$/, "")
        .replace(/\/index$/, "");
      const to = target.split("/")[0] ?? "";

      if (target.startsWith("..") || to === from) {
        continue;
      }

      found.push({ from, target, file });
    }
  }

  return found;
}

describe("boundaries", () => {
  test("a service imports another service's module only for types, infrastructure or the allow-list", async () => {
    const imports = await crossServiceImports();
    const used = new Set<string>();
    const violations: string[] = [];

    for (const { from, target, file } of imports) {
      const pair = `${from} -> ${target}`;

      if (INFRASTRUCTURE.has(target.split("/")[0] ?? "")) {
        continue;
      }

      // definitions: enums, zod schemas and types, no state
      if (/(^|\/)(types|schema)$/.test(target)) {
        continue;
      }

      if (ALLOWED[pair] !== undefined) {
        used.add(pair);
        continue;
      }

      violations.push(`${file}: ${pair}`);
    }

    expect(violations).toEqual([]);
    // an entry nothing needs any more must go
    expect(Object.keys(ALLOWED).filter((pair) => !used.has(pair))).toEqual([]);
  });

  test("the allowed-wait list has no cycle", () => {
    const visiting = new Set<string>();
    const done = new Set<string>();
    const cycles: string[] = [];

    const visit = (node: string, path: string[]) => {
      if (done.has(node)) {
        return;
      }

      if (visiting.has(node)) {
        cycles.push([...path, node].join(" -> "));
        return;
      }

      visiting.add(node);

      for (const next of ALLOWED_WAITS[node] ?? []) {
        visit(next, [...path, node]);
      }

      visiting.delete(node);
      done.add(node);
    };

    for (const node of Object.keys(ALLOWED_WAITS)) {
      visit(node, []);
    }

    expect(cycles).toEqual([]);
  });

  describe("consumers registered as src/index.ts does", () => {
    let bus: EventBus;
    // biome-ignore lint/complexity/useLiteralKeys: a private field, read for the check
    const subscriptions = () => bus["subscriptions"];

    beforeEach(async () => {
      Object.assign(EventBus, { _instance: undefined });
      bus = EventBus.instance;
      // NOTE: the transports and CronScheduler.setup (timers) register no durable consumer
      MessagingAdapter.instance.setup();
      Notices.instance.setup();
      Commands.instance.setup();
      ScheduledDelivery.instance.setup();
      CronScheduler.instance.subscribe();
      AutomationService.instance.setup();
      MessageHandler.instance.setup();
      Memory.instance.setup();
      FactDistiller.instance.setup();
      SettingsService.instance.setup();
      ListsService.instance.setup();
      ContactsService.instance.setup();
      EmailService.instance.setup();
      ResearchService.instance.setup();
      ServerUpdate.instance.setup();
      setupAiAuth();
      setupMcpAuth();
      ConnectorService.instance.setup();
      setupInternalApi();
      AppStream.instance.setup();
      await AppChannel.instance.setup();
      await IdentityService.instance.setup();
      await AuthorizationService.instance.setup();
      await CalendarService.instance.setup();
    });

    test("this registration follows src/index.ts", async () => {
      const source = await Bun.file(resolve(SERVICES, "../index.ts")).text();
      const calls = [...source.matchAll(/(\w+)\.instance\.(setup|subscribe)\(\)|(setup\w+)\(\)/g)]
        .map((match) => match[3] ?? `${match[1]}.${match[2]}`)
        .filter(
          (call) =>
            !["DiscordSingleton.setup", "SignalSingleton.setup", "CronScheduler.setup"].includes(
              call,
            ),
        );

      expect(calls).toEqual([
        "MessagingAdapter.setup",
        "Notices.setup",
        "Commands.setup",
        "ScheduledDelivery.setup",
        "CronScheduler.subscribe",
        "AutomationService.setup",
        "MessageHandler.setup",
        "Memory.setup",
        "FactDistiller.setup",
        "SettingsService.setup",
        "ListsService.setup",
        "ContactsService.setup",
        "EmailService.setup",
        "ResearchService.setup",
        "ServerUpdate.setup",
        "setupAiAuth",
        "setupMcpAuth",
        "ConnectorService.setup",
        "setupInternalApi",
        "AppStream.setup",
        "AppChannel.setup",
        "IdentityService.setup",
        "AuthorizationService.setup",
        "CalendarService.setup",
      ]);
    });

    test("every catalog command has exactly one durable consumer", () => {
      const wrong: string[] = [];

      for (const type of Object.values(EEventType)) {
        // test-only commands have no consumer in the app
        if (EVENT_KINDS[type] !== EEventKind.Command || type.startsWith("test.")) {
          continue;
        }

        const consumers = subscriptions().filter(
          (subscription) =>
            subscription.type === type && subscription.mode === ESubscriptionMode.Durable,
        );

        if (consumers.length !== 1) {
          wrong.push(`${type}: ${consumers.length}`);
        }
      }

      expect(wrong).toEqual([]);
    });

    test("every wait in the allowed-wait list points at a command consumer", () => {
      const commandConsumers = new Set(
        subscriptions()
          .filter((subscription) => EVENT_KINDS[subscription.type] === EEventKind.Command)
          .map((subscription) => subscription.consumer),
      );

      expect(
        Object.values(ALLOWED_WAITS)
          .flat()
          .filter((consumer) => !commandConsumers.has(consumer)),
      ).toEqual([]);
    });
  });
});
