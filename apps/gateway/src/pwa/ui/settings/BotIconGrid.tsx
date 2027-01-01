/** @jsxImportSource hono/jsx/dom */
import { useId } from "hono/jsx/dom";
import { EBotIcon } from "../../model/Chat";
import { strings } from "../../strings";
import { accentClass } from "../components/BotAvatar";
import { Icon } from "../components/Icon";

// The twelve icons in rows of six round buttons under their label; the selected one is filled, in
// its accent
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
    <div class="bot-icons">
      <p class="bot-icons-label" id={id}>
        {strings.label_icon}
      </p>
      <div class="bot-icon-grid" role="radiogroup" aria-labelledby={id}>
        {Object.values(EBotIcon).map((icon) => {
          const isPicked = icon === selected;
          let classes = "bot-icon";

          if (isPicked) {
            classes += ` picked ${accentClass(icon)}`;
          }

          return (
            <label key={icon} class={classes}>
              <input
                type="radio"
                name={id}
                checked={isPicked}
                disabled={!enabled}
                onChange={() => onSelect(icon)}
              />
              <Icon name={icon} filled={isPicked} />
            </label>
          );
        })}
      </div>
    </div>
  );
}
