import { createMessageTurnId } from "@bellaclaw/behavior-logs";
import { EEventType } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { createLogger, type TLogger } from "@bellaclaw/shared";
import {
  ChannelType,
  Client,
  DiscordAPIError,
  Events,
  GatewayIntentBits,
  type Message,
  Partials,
} from "discord.js";
import { EventBus, type TEventDraft } from "../events";
import { IdentityService } from "../identity";
import { MessagingAdapter } from "../messaging";
import { createCanonicalChatKey } from "../messaging/chat-key";
import {
  EMessagePlatform,
  readAttachment,
  SUPPORTED_IMAGE_TYPES,
  type TAttachmentRef,
  type TMessageTransport,
  UndeliverableError,
} from "../messaging/types";

const DISCORD_MESSAGE_MAX_LENGTH = 2_000;

export class DiscordSingleton implements TMessageTransport {
  private static _instance: DiscordSingleton;
  private logger: TLogger = createLogger("DISCORD");
  private client: Client;
  private retryDelayMs = 30_000;
  private setupBootGraceMs = 30_000;
  private publishRetryDelaysMs = [1_000, 5_000, 30_000];
  public platform = EMessagePlatform.Discord;

  private constructor() {
    this.client = this.createClient();
  }

  // NOTE: a client whose login failed is destroyed and cannot log in again
  private createClient(): Client {
    const client = new Client({
      intents: [GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
      partials: [Partials.Channel],
    });
    client.once(Events.ClientReady, (ready) => {
      void this.onReady(ready);
    });
    client.on(Events.MessageCreate, this.handleMessage.bind(this));

    return client;
  }

  public static get instance() {
    if (!DiscordSingleton._instance) {
      DiscordSingleton._instance = new DiscordSingleton();
    }

    return DiscordSingleton._instance;
  }

  private async handleMessage(message: Message) {
    if (message.channel.type !== ChannelType.DM) {
      return;
    }

    if (message.author.bot) {
      return;
    }

    if (message.author.id === this.client.user?.id) {
      return;
    }

    if (!this.client.user?.id) {
      return;
    }

    // NOTE: the reference names the message, not the CDN URL, which expires
    const attachments: TAttachmentRef[] = [];
    for (const attachment of message.attachments.values()) {
      const mimeType = attachment.contentType;
      if (mimeType === null || !SUPPORTED_IMAGE_TYPES.includes(mimeType)) {
        continue;
      }

      attachments.push({
        id: `${message.id}:${attachment.id}`,
        mimeType,
        channel: EMessagePlatform.Discord,
        sourceAddress: message.author.id,
      });
    }

    if (message.content.trim().length === 0 && attachments.length === 0) {
      return;
    }

    const receivedAt = Date.now();
    const chatId = createCanonicalChatKey(EMessagePlatform.Discord, message.author.id);
    // the trace names the conversation: an address with an active link means its account's
    const conversationKey = await IdentityService.instance.conversationKeyOf(chatId);

    const draft: TEventDraft<EEventType.MessageReceived> = {
      type: EEventType.MessageReceived,
      source: "discord",
      key: chatId,
      trace: {
        turnId: createMessageTurnId(),
        chatId: conversationKey,
        platform: EMessagePlatform.Discord,
      },
      // the chat key is the conversation and the owner
      payload: {
        conversationKey: chatId,
        ownerKey: chatId,
        channel: EMessagePlatform.Discord,
        replyAddress: message.author.id,
        content: message.content,
        attachments,
        receivedAt,
      },
      causationId: undefined,
      dedupeKey: `discord:${message.id}`,
    };

    // NOTE: Discord delivers a message once. The dedupe key makes a retry after a commit whose
    // answer was lost store nothing
    let attempt = 0;
    while (true) {
      try {
        await EventBus.instance.publish(draft);
        return;
      } catch (error) {
        const delayMs = this.publishRetryDelaysMs[attempt];
        if (delayMs === undefined) {
          this.logger.error(`handleMessage: inbound Discord message failed: ${String(error)}`);
          return;
        }

        attempt += 1;
        this.logger.warning(`Inbound Discord message publish failed, retrying: ${String(error)}`);
        await Bun.sleep(delayMs);
      }
    }
  }

  private async onReady(c: Client<true>) {
    this.logger.info(`Logged in as ${c.user.tag}!`);
  }

  // NOTE: a 4xx answer other than a rate limit, such as closed DMs or an unknown user, is final
  public async sendText(address: string, text: string): Promise<void> {
    try {
      const user = await this.client.users.fetch(address);

      let remainingText = text;

      while (remainingText.length > DISCORD_MESSAGE_MAX_LENGTH) {
        let chunkEnd = remainingText.lastIndexOf("\n", DISCORD_MESSAGE_MAX_LENGTH - 1) + 1;

        if (chunkEnd <= 1) {
          chunkEnd = DISCORD_MESSAGE_MAX_LENGTH;
        }

        await user.send(remainingText.slice(0, chunkEnd));
        remainingText = remainingText.slice(chunkEnd);
      }

      await user.send(remainingText);
    } catch (error) {
      if (
        error instanceof DiscordAPIError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 429
      ) {
        throw new UndeliverableError(error.message);
      }

      throw error;
    }
  }

  public async fetchAttachment(
    ref: TAttachmentRef,
    maxBytes: number,
  ): Promise<TOption<Uint8Array>> {
    const [messageId, attachmentId] = ref.id.split(":");
    if (messageId === undefined || attachmentId === undefined) {
      throw new Error("Invalid Discord attachment reference");
    }

    const user = await this.client.users.fetch(ref.sourceAddress);
    const channel = await user.createDM();
    // NOTE: a cached message still carries the URL it arrived with, which expires
    const message = await channel.messages.fetch({ message: messageId, force: true });
    const attachment = message.attachments.get(attachmentId);
    if (attachment === undefined) {
      throw new Error("Discord attachment is missing");
    }

    if (attachment.size > maxBytes) {
      return undefined;
    }

    const response = await fetch(attachment.url);
    if (!response.ok) {
      throw new Error(`Discord attachment fetch failed with status ${response.status}`);
    }

    return readAttachment(response, maxBytes);
  }

  // NOTE: Discord keeps the file with the message; there is nothing to delete
  public async deleteAttachment(): Promise<void> {
    return;
  }

  public async setup(): Promise<void> {
    const token = Bun.env.DISCORD_TOKEN;
    if (token === undefined || token.trim().length === 0) {
      this.logger.info("Discord disabled");
      return;
    }

    MessagingAdapter.instance.registerTransport(this);

    const loggedIn = await Promise.race([
      this.loginWithRetries(token).then(() => true),
      Bun.sleep(this.setupBootGraceMs).then(() => false),
    ]);

    if (!loggedIn) {
      this.logger.warning(
        `Discord is not connected after ${this.setupBootGraceMs}ms; continuing boot and retrying in the background`,
      );
    }
  }

  private async loginWithRetries(token: string) {
    while (true) {
      try {
        await this.client.login(token);
        return;
      } catch (error) {
        this.logger.error(`Discord login failed: ${String(error)}`);
      }

      await Bun.sleep(this.retryDelayMs);
      this.client = this.createClient();
    }
  }
}
