import type { TOption } from "@bellaclaw/shared";
import type { TModelChoice } from "./Models";

export const BELLACLAW_CHAT_ID = "bellaclaw";

const NEW_CHAT_PREFIX = "new:";

// The id of a plain chat not created yet: its screen shows at once, and its first send creates the
// chat
export function newChatId(): string {
  return NEW_CHAT_PREFIX + crypto.randomUUID();
}

export function isNewChatId(chatId: string): boolean {
  return chatId.startsWith(NEW_CHAT_PREFIX);
}

// icon of a plain chat; the UI maps each value to a Material symbol
export enum EChatIcon {
  Code = "code",
  Translate = "translate",
  Bakery = "bakery",
  Filter = "filter",
  Rocket = "rocket",
  Lightbulb = "lightbulb",
  Terminal = "terminal",
  Flight = "flight",
  Music = "music",
  Science = "science",
  Pets = "pets",
  Calculate = "calculate",
}

// BellaClaw's chat, or a plain chat. A plain chat's title is undefined until the server writes one
// (always for a new chat); its model is undefined while none is picked, none was used last on this
// page and the account's models are not loaded
export type TChat =
  | { kind: "bellaclaw"; id: string }
  | {
      kind: "plain";
      id: string;
      title: TOption<string>;
      icon: EChatIcon;
      model: TOption<TModelChoice>;
    };
