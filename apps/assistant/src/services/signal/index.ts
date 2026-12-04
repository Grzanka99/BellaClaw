import { createMessageTurnId } from "@bellaclaw/behavior-logs";
import { EEventType } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { createLogger, type TLogger } from "@bellaclaw/shared";
import { ESubscriptionMode, EventBus, type TEventDraft } from "../events";
import { IdentityService, type TChatAddress } from "../identity";
import { MessagingAdapter } from "../messaging";
import { createCanonicalChatKey } from "../messaging/chat-key";
import { EMessagePlatform, type TAttachmentRef, type TMessageTransport } from "../messaging/types";
import { SignalClient, type TSignalInboundMessage } from "./client";

export class SignalSingleton implements TMessageTransport {
  private static _instance: TOption<SignalSingleton>;
  private logger: TLogger = createLogger("SIGNAL");
  private client: TOption<SignalClient>;
  private setupPromise: TOption<Promise<void>>;
  private retryDelayMs = 2000;
  private setupBootGraceMs = 30_000;
  private publishRetryDelaysMs = [1_000, 5_000, 30_000];
  public platform = EMessagePlatform.Signal;

  private constructor() {}

  public static get instance() {
    if (!SignalSingleton._instance) {
      SignalSingleton._instance = new SignalSingleton();
    }

    return SignalSingleton._instance;
  }

  public async setup() {
    if (this.client !== undefined) {
      return;
    }

    if (this.setupPromise !== undefined) {
      return this.setupPromise;
    }

    if (Bun.env.SIGNAL_ENABLED !== "true") {
      this.logger.info("Signal disabled");
      return;
    }

    const bus = EventBus.instance;
    const turnTypingEvents: [
      EEventType.TurnRequested | EEventType.TurnCompleted | EEventType.TurnFailed,
      boolean,
    ][] = [
      [EEventType.TurnRequested, true],
      [EEventType.TurnCompleted, false],
      [EEventType.TurnFailed, false],
    ];

    // typing follows the turn's origin channel and reply address
    for (const [type, typing] of turnTypingEvents) {
      bus.subscribe({
        consumer: "signal-typing",
        type,
        mode: ESubscriptionMode.Live,
        backoffMs: [],
        handler: (event) =>
          this.setTyping(
            { channel: event.payload.channel, address: event.payload.replyAddress },
            typing,
          ),
      });
    }
    // a dead letter names only its chat
    bus.subscribe({
      consumer: "signal-typing",
      type: EEventType.EventDeadLettered,
      mode: ESubscriptionMode.Live,
      backoffMs: [],
      handler: async (event) => {
        if (event.trace.chatId === undefined) {
          return;
        }

        const resolved = await IdentityService.instance.resolve(event.trace.chatId);
        await this.setTyping(resolved?.destination, false);
      },
    });

    this.setupPromise = this.setupWithRetries().catch((error) => {
      this.logger.error(`Signal setup failed: ${String(error)}`);
    });

    await Promise.race([this.setupPromise, Bun.sleep(this.setupBootGraceMs)]);

    if (this.client === undefined) {
      this.logger.warning(
        `Signal is not connected after ${this.setupBootGraceMs}ms; continuing boot and retrying in the background`,
      );
    }
  }

  private async setupWithRetries() {
    const baseUrl = Bun.env.SIGNAL_CLI_RPC_URL;
    const phoneNumber = Bun.env.SIGNAL_PHONE_NUMBER;

    if (baseUrl === undefined || baseUrl.trim().length === 0) {
      this.logger.error("SIGNAL_CLI_RPC_URL is required when Signal is enabled");
      return;
    }

    if (phoneNumber === undefined || phoneNumber.trim().length === 0) {
      this.logger.error("SIGNAL_PHONE_NUMBER is required when Signal is enabled");
      return;
    }

    let client: SignalClient;
    try {
      client = new SignalClient({ baseUrl, phoneNumber });
    } catch (error) {
      this.logger.error(`Invalid Signal configuration: ${String(error)}`);
      return;
    }

    while (this.client === undefined) {
      let ready = false;
      try {
        ready = await client.checkReadiness();
      } catch (error) {
        this.logger.error(`signal-cli-rest-api readiness check failed: ${String(error)}`);
      }

      if (!ready) {
        this.logger.error("signal-cli-rest-api is not ready");
        await Bun.sleep(this.retryDelayMs);
        continue;
      }

      let unsubscribe: TOption<() => void>;
      try {
        unsubscribe = await client.subscribe(this.handleInboundMessage.bind(this));
      } catch (error) {
        this.logger.error(`Signal receive subscription failed: ${String(error)}`);
      }

      if (unsubscribe === undefined) {
        this.logger.error(
          "Signal receive subscription failed; inbound Signal messages are inactive",
        );
        await Bun.sleep(this.retryDelayMs);
        continue;
      }

      this.client = client;
      MessagingAdapter.instance.registerTransport(this);
      this.logger.info("Signal receive subscription active");
    }
  }

  public async sendText(address: string, text: string): Promise<void> {
    if (this.client === undefined) {
      throw new Error("Signal client is not initialized");
    }

    await this.client.sendText(address, text);
  }

  public async fetchAttachment(
    ref: TAttachmentRef,
    maxBytes: number,
  ): Promise<TOption<Uint8Array>> {
    if (this.client === undefined) {
      throw new Error("Signal client is not initialized");
    }

    return this.client.fetchAttachment(ref.id, maxBytes);
  }

  public async deleteAttachment(ref: TAttachmentRef): Promise<void> {
    if (this.client === undefined) {
      throw new Error("Signal client is not initialized");
    }

    await this.client.deleteAttachment(ref.id);
  }

  private async handleInboundMessage(message: TSignalInboundMessage) {
    const ownNumber = Bun.env.SIGNAL_PHONE_NUMBER;
    if (ownNumber !== undefined && message.sourceNumber === ownNumber) {
      return;
    }

    if (message.message.trim().length === 0 && message.attachments.length === 0) {
      return;
    }

    const receivedAt = Date.now();

    // NOTE: a sender retrying after a network drop re-delivers the same message under the
    // same timestamp, and signal-cli passes every copy through
    let dedupeKey: TOption<string>;
    if (message.timestamp !== undefined) {
      dedupeKey = `signal:${message.sourceNumber}:${message.timestamp}`;
    }

    const chatId = createCanonicalChatKey(EMessagePlatform.Signal, message.sourceNumber);
    // the trace names the conversation: an address with an active link means its account's
    const conversationKey = await IdentityService.instance.conversationKeyOf(chatId);
    const draft: TEventDraft<EEventType.MessageReceived> = {
      type: EEventType.MessageReceived,
      source: "signal",
      key: chatId,
      trace: {
        turnId: createMessageTurnId(),
        chatId: conversationKey,
        platform: EMessagePlatform.Signal,
      },
      // the chat key is the conversation and the owner
      payload: {
        conversationKey: chatId,
        ownerKey: chatId,
        channel: EMessagePlatform.Signal,
        replyAddress: message.sourceNumber,
        content: message.message,
        attachments: message.attachments,
        receivedAt,
      },
      causationId: undefined,
      dedupeKey,
    };

    // NOTE: signal-cli has already taken the message off the server, so a failed publish loses
    // it. The dedupe key makes a retry after a commit whose answer was lost store nothing
    let attempt = 0;
    while (true) {
      try {
        await EventBus.instance.publish(draft);
        break;
      } catch (error) {
        const delayMs = this.publishRetryDelaysMs[attempt];
        if (delayMs === undefined) {
          this.logger.error(`Inbound Signal message lost: ${String(error)}`);
          return;
        }

        attempt += 1;
        this.logger.warning(`Inbound Signal message publish failed, retrying: ${String(error)}`);
        await Bun.sleep(delayMs);
      }
    }

    // the receipt tells the sender the message is stored
    const client = this.client;
    if (client !== undefined) {
      if (message.timestamp !== undefined) {
        void client.sendReadReceipt(message.sourceNumber, message.timestamp).catch((error) => {
          this.logger.error(`sendReadReceipt failed: ${String(error)}`);
        });
      } else {
        this.logger.warning("sendReadReceipt skipped: Signal message timestamp missing");
      }
    }
  }

  private async setTyping(destination: TOption<TChatAddress>, typing: boolean): Promise<void> {
    const client = this.client;

    if (
      client === undefined ||
      destination === undefined ||
      destination.channel !== EMessagePlatform.Signal
    ) {
      return;
    }

    try {
      if (typing) {
        await client.showTyping(destination.address);
      } else {
        await client.hideTyping(destination.address);
      }
    } catch (error) {
      this.logger.error(`setTyping(${typing}) failed: ${String(error)}`);
    }
  }
}
