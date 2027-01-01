/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useId } from "hono/jsx/dom";
import { Icon } from "./Icon";
import { keepRendered } from "./keepRendered";

type TOptionListProps<T> = {
  options: T[];
  selected: TOption<T>;
  label: (option: T) => string;
  onSelect: (option: T) => void;
  // what is chosen, for screen readers
  name: string;
  enabled?: boolean;
};

// A list of options, 3 px apart, the group's outer corners round. The selected one turns into a
// primary pill with a tick, with the fast spring. The caller bounds its height to scroll it
export function OptionList<T>({
  options,
  selected,
  label,
  onSelect,
  name,
  enabled,
}: TOptionListProps<T>) {
  const id = useId();

  return (
    <div class="option-list" role="radiogroup" aria-label={name}>
      {options.map((option) => {
        const isPicked = option === selected;
        let classes = "option";

        if (isPicked) {
          classes += " picked";
        }

        return (
          <label key={label(option)} class={classes}>
            <input
              type="radio"
              name={id}
              checked={isPicked}
              disabled={enabled === false}
              onChange={(event: Event) => {
                keepRendered(event);
                onSelect(option);
              }}
            />
            <span class="option-text">{label(option)}</span>
            <Icon name="check" />
          </label>
        );
      })}
    </div>
  );
}
