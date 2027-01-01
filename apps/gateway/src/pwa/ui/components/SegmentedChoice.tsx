/** @jsxImportSource hono/jsx/dom */
import { useEffect, useId, useRef } from "hono/jsx/dom";
import { keepRendered } from "./keepRendered";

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
// turns into a primary pill and grows a little, with the fast spring. Choices that do not fit the
// width keep their own widths and scroll sideways, the picked one in view
export function SegmentedChoice<T>({
  options,
  selected,
  label,
  onSelect,
  name,
  enabled,
}: TSegmentedChoiceProps<T>) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const pickedIndex = options.indexOf(selected);

  useEffect(() => {
    const row = group.current;
    const picked = row?.children[pickedIndex];

    if (row === null || !(picked instanceof HTMLElement)) {
      return;
    }

    if (picked.offsetLeft < row.scrollLeft) {
      row.scrollLeft = picked.offsetLeft;
    } else if (picked.offsetLeft + picked.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = picked.offsetLeft + picked.offsetWidth - row.clientWidth;
    }
  }, [pickedIndex]);

  return (
    <div ref={group} class="segmented-choice" role="radiogroup" aria-label={name}>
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
              onChange={(event: Event) => {
                keepRendered(event);
                onSelect(option);
              }}
            />
            <span>{label(option)}</span>
          </label>
        );
      })}
    </div>
  );
}
