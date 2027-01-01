/** @jsxImportSource hono/jsx/dom */
import { useId } from "hono/jsx/dom";

type TSegmentedChoiceProps<T> = {
  options: T[];
  selected: T;
  label: (option: T) => string;
  onSelect: (option: T) => void;
  // what is chosen, for screen readers
  name: string;
  enabled?: boolean;
};

// Connected buttons for one choice of options: 3 px apart, the outer ends round. The selected one
// turns into a primary pill and grows a little, with the fast spring
export function SegmentedChoice<T>({
  options,
  selected,
  label,
  onSelect,
  name,
  enabled,
}: TSegmentedChoiceProps<T>) {
  const id = useId();

  return (
    <div class="segmented-choice" role="radiogroup" aria-label={name}>
      {options.map((option) => {
        const isPicked = option === selected;
        let classes = "segment";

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
              onChange={() => onSelect(option)}
            />
            <span>{label(option)}</span>
          </label>
        );
      })}
    </div>
  );
}
