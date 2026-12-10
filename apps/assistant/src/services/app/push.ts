import type { EConversationKind } from "@bellaclaw/database";
import { appDevicesTable, EEventType } from "@bellaclaw/database";
import {
  APP_PUSH_MAX_BYTES,
  createLogger,
  repositoryPath,
  type TAppPush,
  type TOption,
} from "@bellaclaw/shared";
import { eq } from "drizzle-orm";
import { ConversationStore } from "../conversation";
import { DatabaseConnector } from "../database";
import { ESubscriptionMode, EventBus } from "../events";
import { IdentityService, type TChatAddress } from "../identity";
import { EMessagePlatform } from "../messaging/types";
import type { AppChannel } from ".";
import { EPushResult, FcmClient } from "./fcm";
import { encryptForDevice, WebPushClient } from "./web-push";

const DEFAULT_FCM_URL = "https://fcm.googleapis.com";
const logger = createLogger("APP");

// The push of a row: its whole text when the JSON fits APP_PUSH_MAX_BYTES, else the longest start
// of it, cut between code points, that does
export function appPush(
  conversationKey: string,
  kind: EConversationKind,
  title: TOption<string>,
  messageId: number,
  revision: number,
  text: string,
): TAppPush {
  const push = { conversationKey, kind, title, messageId, revision, text, truncated: false };

  if (Buffer.byteLength(JSON.stringify(push)) <= APP_PUSH_MAX_BYTES) {
    return push;
  }

  let room =
    APP_PUSH_MAX_BYTES - Buffer.byteLength(JSON.stringify({ ...push, text: "", truncated: true }));
  let cut = "";

  for (const char of text) {
    // as JSON writes it, without the quotes
    const size = Buffer.byteLength(JSON.stringify(char)) - 2;

    if (size > room) {
      break;
    }

    room -= size;
    cut += char;
  }

  return { ...push, text: cut, truncated: true };
}

// The App channel's push: subscribes, and returns what loads the FCM credential and the VAPID
// key, which answers the VAPID public key while Web Push is on. channel: whose open streams hold
// a push back
export function setupPush(
  channel: AppChannel,
  backoffMs: number[],
): () => Promise<TOption<string>> {
  // undefined while FCM push is off: no FCM credential is configured
  let fcmClient: TOption<FcmClient>;
  // undefined while Web Push is off: no gateway public URL, or no usable VAPID key
  let webPushClient: TOption<WebPushClient>;

  // NOTE: one push for each reply, delivery or notice row on the app channel, to every device of
  // the account, while it has no app stream open: FCM for an Android device, Web Push for a
  // browser; a device whose push service is off is left out. The row is stored already, whatever
  // the push service does. A token or endpoint the push service no longer knows unregisters its
  // device and is not tried again; any other failure is retried, then logged and acked. When the
  // push services knew none of the devices left, of either kind, the app is gone: the row's text
  // goes as a reply to the account's linked chat, if it has one, and is not stored again. A
  // finished list's card is the app's only and goes nowhere else
  EventBus.instance.subscribe({
    consumer: "app",
    type: EEventType.ConversationChanged,
    mode: ESubscriptionMode.Durable,
    backoffMs,
    handler: async (event, ctx) => {
      const { conversationKey, ownerKey, revision, messageId } = event.payload;
      const fcm = fcmClient;
      const webPush = webPushClient;
      const accountId = IdentityService.instance.accountIdOf(ownerKey);

      if (
        (fcm === undefined && webPush === undefined) ||
        messageId === undefined ||
        accountId === undefined
      ) {
        return;
      }

      if (channel.hasOpenStream(accountId)) {
        return;
      }

      const message = await ConversationStore.instance.findMessage(conversationKey, messageId);

      if (message === undefined || message.channel !== EMessagePlatform.App) {
        return;
      }

      const rows = await DatabaseConnector.instance.run((db) =>
        db.select().from(appDevicesTable).where(eq(appDevicesTable.accountId, accountId)),
      );
      // the devices whose push service is on, each with what sends it a body
      const devices = rows.flatMap((device) => {
        const { endpoint, fcmToken } = device;

        if (endpoint !== null && webPush !== undefined) {
          return [
            { device, send: (body: Uint8Array<ArrayBuffer>) => webPush.send(endpoint, body) },
          ];
        }

        if (fcmToken !== null && fcm !== undefined) {
          return [
            {
              device,
              send: (body: Uint8Array<ArrayBuffer>) =>
                fcm.send(fcmToken, Buffer.from(body).toString("base64url")),
            },
          ];
        }

        return [];
      });
      const plaintext = JSON.stringify(
        appPush(conversationKey, message.kind, message.title, messageId, revision, message.message),
      );
      const gone: string[] = [];
      let failure: TOption<string>;

      for (const { device, send } of devices) {
        try {
          const body = await encryptForDevice(plaintext, device.publicKey, device.authSecret);

          if ((await send(body)) === EPushResult.Unregistered) {
            gone.push(device.id);
          }
        } catch (error) {
          failure = String(error);
          logger.warning(`Push to device ${device.id} failed: ${failure}`);
        }
      }

      let fallback: TOption<TChatAddress>;

      if (gone.length > 0 && gone.length === devices.length && message.listFinished === null) {
        const destination = (await IdentityService.instance.resolve(conversationKey))?.destination;

        if (destination !== undefined && destination.channel !== EMessagePlatform.App) {
          fallback = destination;
        }
      }

      if (gone.length > 0) {
        logger.info(
          `The push service no longer knows devices ${gone.join(", ")}; unregistering them`,
        );
        await ctx.transact(async (_tx, emit) => {
          for (const deviceId of gone) {
            emit(
              EEventType.AppDeviceUnregisterRequested,
              { deviceId, accountId },
              deviceId,
              "global",
            );
          }

          if (fallback !== undefined) {
            emit(
              EEventType.ReplyReady,
              {
                conversationKey,
                ownerKey,
                channel: fallback.channel,
                replyAddress: fallback.address,
                kind: message.kind,
                text: message.message,
              },
              undefined,
              conversationKey,
            );
          }
        });
      }

      if (failure === undefined) {
        return;
      }

      if (!ctx.lastAttempt) {
        throw new Error(failure);
      }

      logger.error(`Push of message ${messageId} in ${conversationKey} given up`);
    },
  });

  return async () => {
    fcmClient = await loadFcm();
    webPushClient = await loadWebPush();

    return webPushClient?.publicKey;
  };
}

// NOTE: the credential is read only here, in the assistant; FCM push stays off without it
async function loadFcm(): Promise<TOption<FcmClient>> {
  const path = Bun.env.BELLACLAW_FCM_CREDENTIALS_PATH?.trim() ?? "";

  if (path.length === 0 || !(await Bun.file(path).exists())) {
    logger.info("FCM push is off: no FCM credential is configured");
    return undefined;
  }

  try {
    const fcm = await FcmClient.load(path, Bun.env.BELLACLAW_FCM_URL?.trim() || DEFAULT_FCM_URL);
    logger.info("FCM push is on");
    return fcm;
  } catch {
    // the error's text could quote the file
    logger.error(`FCM push is off: the FCM credential at ${path} is not a service-account key`);
    return undefined;
  }
}

// NOTE: the VAPID key is read only here, in the assistant, and created on the first boot with a
// gateway. The JWT's sub is the gateway's public URL
async function loadWebPush(): Promise<TOption<WebPushClient>> {
  const subject = Bun.env.BELLACLAW_GATEWAY_PUBLIC_URL?.trim() ?? "";
  const path =
    Bun.env.BELLACLAW_VAPID_KEY_PATH?.trim() || repositoryPath(".secrets", "vapid-key.json");

  if (subject.length === 0) {
    logger.info("Web Push is off: no gateway public URL is configured");
    return undefined;
  }

  try {
    const webPush = await WebPushClient.load(path, subject);
    logger.info("Web Push is on");
    return webPush;
  } catch {
    // the error's text could quote the file
    logger.error(`Web Push is off: the VAPID key at ${path} cannot be read or created`);
    return undefined;
  }
}
