import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { AppLogger, EBehaviorLogLevel } from "@bellaclaw/behavior-logs";
import { EEventType } from "@bellaclaw/database";
import { UPDATER_READY_FILE } from "@bellaclaw/shared";
import { setupAiAuth } from "./services/ai/auth";
import { startAiOAuthKeepAlive } from "./services/ai/auth/oauth-keep-alive";
import { AppChannel } from "./services/app";
import { AppStream } from "./services/app-stream";
import { AuthorizationService } from "./services/authorization";
import { AutomationService } from "./services/automation";
import { CalendarService } from "./services/calendar";
import { Commands } from "./services/commands";
import { ConnectorService } from "./services/connectors";
import {
  setupMcpAuth,
  startMcpAuthServer,
  stopMcpAuthServer,
} from "./services/connectors/mcp/auth";
import { ContactsService } from "./services/contacts";
import { CronScheduler } from "./services/cron";
import { DiscordSingleton } from "./services/discord";
import { EmailService } from "./services/email";
import { EventBus } from "./services/events";
import { IdentityService } from "./services/identity";
import {
  setupInternalApi,
  startInternalApiServer,
  stopInternalApiServer,
} from "./services/internal-api";
import { ListsService } from "./services/lists";
import { Memory } from "./services/memory";
import { FactDistiller } from "./services/memory/distill";
import { MessageHandler } from "./services/message-handler";
import { MessagingAdapter } from "./services/messaging";
import { Notices } from "./services/notices";
import { ResearchService } from "./services/research";
import { ScheduledDelivery } from "./services/scheduling/delivery";
import { ServerUpdate } from "./services/server-update";
import { SettingsService } from "./services/settings";
import { SignalSingleton } from "./services/signal";

async function init(): Promise<void> {
  const start = performance.now();
  const turnId = `boot:${crypto.randomUUID()}`;

  console.time("init");

  AppLogger.instance.record({
    trace: {
      turnId,
      chatId: undefined,
      platform: undefined,
    },
    event: "app.boot.start",
    component: "app",
    level: EBehaviorLogLevel.Info,
    summary: "Application boot started",
    metadata: {
      databaseMode: Bun.env.BELLACLAW_DATABASE_MODE ?? null,
      nodeEnv: Bun.env.NODE_ENV ?? null,
      signalEnabled: Bun.env.SIGNAL_ENABLED === "true",
    },
  });

  try {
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
    if (Bun.env.BELLACLAW_MCP_PUBLIC_URL?.trim()) {
      startMcpAuthServer();
    }
    await IdentityService.instance.setup();
    await AuthorizationService.instance.setup();
    await Promise.all([
      CalendarService.instance.setup(),
      DiscordSingleton.instance.setup(),
      SignalSingleton.instance.setup(),
    ]);
    await EventBus.instance.start();
    // after the bus: a command published before it starts is abandoned
    startInternalApiServer();
    await CronScheduler.instance.setup();
    await EmailService.instance.startWatching();
    await EventBus.instance.publish({
      type: EEventType.AppStarted,
      source: "app",
      key: "global",
      trace: { turnId, chatId: undefined, platform: undefined },
      payload: {},
      causationId: undefined,
      dedupeKey: undefined,
    });
    startAiOAuthKeepAlive();

    AppLogger.instance.record({
      trace: {
        turnId,
        chatId: undefined,
        platform: undefined,
      },
      event: "app.boot.complete",
      component: "app",
      level: EBehaviorLogLevel.Info,
      success: true,
      durationMs: performance.now() - start,
      summary: "Application boot completed",
    });

    // only the container deployment shares this folder with the updater
    const updaterDirectory = Bun.env.BELLACLAW_UPDATER_DIR;

    if (updaterDirectory !== undefined) {
      const temporary = join(updaterDirectory, `.${UPDATER_READY_FILE}.${crypto.randomUUID()}`);

      await mkdir(updaterDirectory, { recursive: true });
      await Bun.write(temporary, "");
      await rename(temporary, join(updaterDirectory, UPDATER_READY_FILE));
      Notices.instance.watchUpdaterNotices(updaterDirectory);
    }
  } catch (error) {
    let serializedError = String(error);

    if (error instanceof Error && error.stack !== undefined) {
      serializedError = error.stack;
    }

    AppLogger.instance.record({
      trace: {
        turnId,
        chatId: undefined,
        platform: undefined,
      },
      event: "app.boot.failed",
      component: "app",
      level: EBehaviorLogLevel.Error,
      success: false,
      durationMs: performance.now() - start,
      summary: "Application boot failed",
      error: serializedError,
    });

    throw error;
  }

  console.timeEnd("init");
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    void Promise.allSettled([
      ConnectorService.instance.close(),
      EmailService.instance.stopWatching(),
      stopMcpAuthServer(),
      stopInternalApiServer(),
      EventBus.instance.stop(),
    ]).then(async () => {
      await AppLogger.instance.close();
      process.exit(0);
    });
  });
}

init();
