/** @jsxImportSource hono/jsx/dom */
import { useId } from "hono/jsx/dom";
import { EBotIcon } from "../../model/Chat";
import { strings } from "../../strings";
import { accentClass, shapeClass } from "../components/BotAvatar";
import { Icon } from "../components/Icon";
import { keepRendered } from "../components/keepRendered";

// what screen readers call each icon
const ICON_LABELS: Record<EBotIcon, string> = {
  [EBotIcon.BakeryDining]: strings.bot_icon_bakery_dining,
  [EBotIcon.Sell]: strings.bot_icon_sell,
  [EBotIcon.FitnessCenter]: strings.bot_icon_fitness_center,
  [EBotIcon.Savings]: strings.bot_icon_savings,
  [EBotIcon.School]: strings.bot_icon_school,
  [EBotIcon.Pets]: strings.bot_icon_pets,
  [EBotIcon.MusicNote]: strings.bot_icon_music_note,
  [EBotIcon.Lightbulb]: strings.bot_icon_lightbulb,
  [EBotIcon.Code]: strings.bot_icon_code,
  [EBotIcon.Flight]: strings.bot_icon_flight,
  [EBotIcon.Science]: strings.bot_icon_science,
  [EBotIcon.LocalFlorist]: strings.bot_icon_local_florist,
};

// The twelve icons in two rows of six, each in its own shape and accent: tinted, and the selected
// one filled and a little larger, with the fast spring
export function BotIconGrid({
  selected,
  enabled,
  onSelect,
}: {
  selected: EBotIcon;
  enabled: boolean;
  onSelect: (icon: EBotIcon) => void;
}) {
  const id = useId();

  return (
    <div class="bot-icon-grid" role="radiogroup" aria-label={strings.label_icon}>
      {Object.values(EBotIcon).map((icon) => {
        let classes = `bot-icon ${shapeClass(icon)} ${accentClass(icon)}`;

        if (icon === selected) {
          classes += " picked";
        }

        return (
          <label key={icon} class={classes}>
            <input
              type="radio"
              name={id}
              checked={icon === selected}
              disabled={!enabled}
              aria-label={ICON_LABELS[icon]}
              onChange={(event: Event) => {
                keepRendered(event);
                onSelect(icon);
              }}
            />
            <Icon name={icon} filled />
          </label>
        );
      })}
    </div>
  );
}
