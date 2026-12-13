import { describe, expect, test } from "bun:test";
import { BELLACLAW_CHAT_ID } from "../../model/Chat";
import { chatIdOf, chatPath, notificationOf } from "./PushNotifications";

// a push's body as the assistant sends it (SAppPush)
function push(fields: Record<string, unknown>) {
  return JSON.stringify({
    conversationKey: "plain:abc",
    kind: "plain",
    messageId: 7,
    revision: 3,
    text: "Hello",
    truncated: false,
    ...fields,
  });
}

describe("PushNotificationsTest", () => {
  test("a push of the BellaClaw chat and of a plain chat show their chat, opened by the chat id", () => {
    expect(notificationOf(() => push({ conversationKey: "bella:acc", kind: "bella" }))).toEqual({
      title: "BellaClaw",
      text: "Hello",
      chatId: BELLACLAW_CHAT_ID,
    });
    expect(notificationOf(() => push({}))).toEqual({
      title: "Chats",
      text: "Hello",
      chatId: "plain:abc",
    });
  });

  test("a push of a bot's chat shows under the bot's name in a fresh process", () => {
    expect(
      notificationOf(() =>
        push({ conversationKey: "agent:ada:cook", kind: "agent", title: "Cook" }),
      ),
    ).toEqual({ title: "Cook", text: "Hello", chatId: "agent:ada:cook" });
  });

  test("the text shows as plain text: marks go, markup stays characters", () => {
    expect(
      notificationOf(() => push({ text: "**Done**: see [the list](https://x.test)" })).text,
    ).toBe("Done: see the list (x.test)");
    expect(notificationOf(() => push({ text: "<img src=x onerror=alert(1)>" })).text).toBe(
      "<img src=x onerror=alert(1)>",
    );
  });

  test("a push that does not parse still shows a notification, which opens the app", () => {
    for (const text of [
      undefined,
      "",
      "not json",
      "null",
      push({ conversationKey: "" }),
      push({ text: 42 }),
    ]) {
      expect(notificationOf(() => text)).toEqual({
        title: "BellaClaw",
        text: "New message",
        chatId: undefined,
      });
    }
    // the push's text could not be decoded
    expect(
      notificationOf(() => {
        throw new TypeError("Undecodable");
      }).text,
    ).toBe("New message");
  });

  test("a tap opens a path of the app's own page, with the chat id in its query only", () => {
    expect(chatPath(BELLACLAW_CHAT_ID)).toBe("/?chat=bellaclaw");
    expect(chatPath("https://evil.test/#x")).toBe("/?chat=https%3A%2F%2Fevil.test%2F%23x");
    expect(chatPath(undefined)).toBe("/");
    expect(chatIdOf({ chatId: "plain:abc" })).toBe("plain:abc");
    expect(chatIdOf({ chatId: undefined })).toBeUndefined();
  });
});
