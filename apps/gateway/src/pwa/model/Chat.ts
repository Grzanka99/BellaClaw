import type { TOption } from "@bellaclaw/shared";

export const BELLACLAW_CHAT_ID = "bellaclaw";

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

// BellaClaw's chat, or a plain chat; a plain chat's title is undefined until the server writes one
export type TChat =
  | { kind: "bellaclaw"; id: string }
  | { kind: "plain"; id: string; title: TOption<string>; icon: EChatIcon };
