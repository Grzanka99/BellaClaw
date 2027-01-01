/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useLayoutEffect, useRef } from "hono/jsx/dom";
import { EBotIcon } from "../../model/Chat";
import { Icon } from "./Icon";

// a bot's accent, which follows its icon
type TAccent = "amber" | "lake" | "iris" | "primary";

// each icon's Material shape (shapes.css) and accent. Bella's gem is hers alone
const FACES: Record<EBotIcon, { shape: string; accent: TAccent }> = {
  [EBotIcon.BakeryDining]: { shape: "cookie9", accent: "amber" },
  [EBotIcon.Sell]: { shape: "softburst", accent: "iris" },
  [EBotIcon.FitnessCenter]: { shape: "slanted", accent: "lake" },
  [EBotIcon.Savings]: { shape: "cookie6", accent: "amber" },
  [EBotIcon.School]: { shape: "pentagon", accent: "iris" },
  [EBotIcon.Pets]: { shape: "clover4", accent: "primary" },
  [EBotIcon.MusicNote]: { shape: "cookie4", accent: "primary" },
  [EBotIcon.Lightbulb]: { shape: "sunny", accent: "amber" },
  [EBotIcon.Code]: { shape: "square", accent: "iris" },
  [EBotIcon.Flight]: { shape: "clamshell", accent: "lake" },
  [EBotIcon.Science]: { shape: "arch", accent: "lake" },
  [EBotIcon.LocalFlorist]: { shape: "flower", accent: "lake" },
};

// the class that makes an icon's shape an element's --shape, as BotIcon.shape on Android
export function shapeClass(icon: EBotIcon): string {
  return `shape-${FACES[icon].shape}`;
}

// the class that makes an icon's accent an element's --accent, as BotIcon.accent on Android
export function accentClass(icon: EBotIcon): string {
  return `accent-${FACES[icon].accent}`;
}

type TAvatarProps = {
  // filled with the accent, as for an unread chat; otherwise tinted with the icon in the accent.
  // Default: filled
  filled?: boolean;
  // what screen readers hear for it, as "unread"; none by default
  label?: string;
};

function ShapeAvatar({
  classes,
  icon,
  filled,
  label,
}: TAvatarProps & { classes: string; icon: string }) {
  let all = `bot-avatar ${classes}`;

  if (filled === false) {
    all += " tinted";
  }

  let role: TOption<string>;

  if (label !== undefined) {
    role = "img";
  }

  // a new icon pops in: it grows out of a smaller, clear one
  const avatar = useRef<HTMLSpanElement>(null);
  const shown = useRef(icon);

  // before paint, so the new glyph never shows at full size first
  useLayoutEffect(() => {
    const glyph = avatar.current?.firstElementChild;

    if (shown.current === icon || glyph === null || glyph === undefined) {
      return;
    }

    shown.current = icon;
    glyph.classList.remove("pop");
    void avatar.current?.offsetWidth;
    glyph.classList.add("pop");
  }, [icon]);

  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is img whenever the label is set
    <span ref={avatar} class={all} role={role} aria-label={label}>
      <Icon name={icon} filled />
    </span>
  );
}

// BellaClaw's avatar: the gem with her icon, in primary
export function BellaClawAvatar(props: TAvatarProps) {
  return <ShapeAvatar {...props} classes="shape-gem accent-primary" icon="smart_toy" />;
}

// A bot's avatar: its icon's shape and accent. A new icon morphs the shape into its own and pops
// in
export function BotAvatar({ icon, ...props }: TAvatarProps & { icon: EBotIcon }) {
  return (
    <ShapeAvatar {...props} classes={`${shapeClass(icon)} ${accentClass(icon)}`} icon={icon} />
  );
}
