// What the service worker shows for a push and opens on a tap. A push is data from the network:
// its shape is checked, and its text only ever becomes a notification's plain text.
import "../../ZodConfig";
import type { TOption } from "@bellaclaw/shared";
import { z } from "zod";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import type { TAppPush, TChatNotification } from "../../model/Push";
import { strings } from "../../strings";
import { plainText } from "../../ui/components/StyledText";
import { webStrings } from "../../webStrings";

// the fields of SAppPush (in @bellaclaw/shared) a notification uses; a field added later is
// ignored
const SAppPushBody: z.ZodType<TAppPush> = z.object({
  conversationKey: z.string().min(1),
  kind: z.string(),
  title: z.string().optional(),
  text: z.string(),
});

// what the worker keeps on a notification for its tap
const SNotificationData = z.object({ chatId: z.string() });

// The notification of the push whose decrypted body read gives: the BellaClaw chat's, a bot's under
// its name, or a plain chat's, with the message as plain text. A push that cannot be read, parsed
// or formatted still shows one, which opens the app: Safari takes the permission from a site whose
// push shows nothing
export function notificationOf(read: () => TOption<string>): TChatNotification {
  try {
    const push = SAppPushBody.safeParse(JSON.parse(read() ?? ""));

    if (push.success && push.data.kind === "bella") {
      return {
        title: strings.channel_bellaclaw,
        text: plainText(push.data.text),
        chatId: BELLACLAW_CHAT_ID,
      };
    }

    if (push.success && push.data.kind === "agent" && push.data.title !== undefined) {
      return {
        title: push.data.title,
        text: plainText(push.data.text),
        chatId: push.data.conversationKey,
      };
    }

    if (push.success) {
      return {
        title: strings.channel_chats,
        text: plainText(push.data.text),
        chatId: push.data.conversationKey,
      };
    }
  } catch {
    // NOTE: undecodable text, no JSON, or a step this browser lacks
  }

  return { title: strings.app_name, text: webStrings.notification_unreadable, chatId: undefined };
}

// the chat id a notification's data names, as the worker stored it
export function chatIdOf(data: unknown): TOption<string> {
  const parsed = SNotificationData.safeParse(data);

  if (!parsed.success) {
    return undefined;
  }

  return parsed.data.chatId;
}

// The page's path that opens chatId: the app's own page, with the chat in the query, never an
// address from a push. Without a chat, the page
export function chatPath(chatId: TOption<string>): string {
  if (chatId === undefined) {
    return "/";
  }

  return `/?${new URLSearchParams({ chat: chatId })}`;
}

// The chat the worker asks an open page to show
export const SOpenChatMessage = z.object({ openChat: z.string() });
