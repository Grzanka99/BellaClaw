import type { TOption } from "@bellaclaw/shared";
import type { TAccountError } from "./Account";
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

// a bot's icon, one of twelve, as the server stores it
export enum EBotIcon {
  BakeryDining = "bakery_dining",
  Sell = "sell",
  FitnessCenter = "fitness_center",
  Savings = "savings",
  School = "school",
  Pets = "pets",
  MusicNote = "music_note",
  Lightbulb = "lightbulb",
  Code = "code",
  Flight = "flight",
  Science = "science",
  LocalFlorist = "local_florist",
}

// A bot: a chat of its own with its name, icon, one-line description, instructions and model. Its
// id is its conversation key
export type TBot = {
  kind: "bot";
  id: string;
  name: string;
  icon: EBotIcon;
  description: string;
  instructions: string;
  model: TModelChoice;
};

// BellaClaw's chat, a plain chat or a bot's chat. A plain chat's title is undefined until the
// server writes one (always for a new chat); its model is undefined while none is picked, none was
// used last on this page and the account's models are not loaded
export type TChat =
  | { kind: "bellaclaw"; id: string }
  | {
      kind: "plain";
      id: string;
      title: TOption<string>;
      icon: EChatIcon;
      model: TOption<TModelChoice>;
    }
  | TBot;

// the outcome of creating a bot: its chat's id, or why the server refused it
export type TCreateBotResult =
  | { kind: "created"; chatId: string }
  | { kind: "failed"; error: TAccountError };
