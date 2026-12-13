/** @jsxImportSource hono/jsx/dom */
import { Icon } from "./Icon";

// an avatar's colour role: its background, the icon in the role's on-colour
export type TAvatarColor = "primary" | "secondary" | "tertiary";

// the bots cycle tertiary, secondary, primary by position, oldest first; BellaClaw stays primary
const BOT_COLORS: TAvatarColor[] = ["tertiary", "secondary", "primary"];

// a bot's avatar colour role, by its position among the bots
export function botColors(position: number): TAvatarColor {
  return BOT_COLORS[position % BOT_COLORS.length] ?? "primary";
}

export function BellaClawAvatar() {
  return <BotAvatar icon="smart_toy" color="primary" />;
}

// a bot's round avatar: its icon, filled, on color
export function BotAvatar({ icon, color }: { icon: string; color: TAvatarColor }) {
  return (
    <span class={`bot-avatar ${color}`}>
      <Icon name={icon} filled />
    </span>
  );
}

export function Dot({ label }: { label: string }) {
  return <span class="dot" role="img" aria-label={label} />;
}
