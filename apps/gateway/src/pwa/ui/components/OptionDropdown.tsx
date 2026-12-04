/** @jsxImportSource hono/jsx/dom */
import { useId, useState } from "hono/jsx/dom";
import { strings } from "../../strings";
import { Icon } from "./Icon";

// the menu's height at most: six options and its padding
const MENU_HEIGHT = 312;
// an option's height, and the menu's padding above and below
const OPTION_HEIGHT = 48;
const MENU_PADDING = 8;

type TOptionDropdownProps<T> = {
  label: string;
  options: T[];
  selected: T;
  optionText: (option: T) => string;
  onSelect: (option: T) => void;
  enabled?: boolean;
};

// An outlined, read-only dropdown that picks one of options: the field shows the selected option,
// a tap opens the options' menu under it or, when the menu does not fit there and the room above is
// larger, over it. The menu is no taller than its side's room and scrolls inside
export function OptionDropdown<T>(props: TOptionDropdownProps<T>) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [above, setAbove] = useState(false);
  const enabled = props.enabled !== false;
  let classes = "dropdown";

  if (expanded) {
    classes += " expanded";
  }

  let menuClasses = "dropdown-menu";

  if (above) {
    menuClasses += " above";
  }

  let arrow = "arrow_drop_down";

  if (expanded) {
    arrow = "arrow_drop_up";
  }

  return (
    <div class={classes}>
      <button
        id={id}
        class="dropdown-field"
        type="button"
        disabled={!enabled}
        aria-haspopup="listbox"
        aria-expanded={String(expanded)}
        onClick={(event: MouseEvent) => {
          if (event.currentTarget instanceof HTMLElement) {
            const field = event.currentTarget.getBoundingClientRect();
            const wanted = Math.min(
              MENU_HEIGHT,
              props.options.length * OPTION_HEIGHT + 2 * MENU_PADDING,
            );
            const below = window.innerHeight - field.bottom - MENU_PADDING;
            // the label's room over the field, then a margin to the window's top
            const above = field.top - 2 * MENU_PADDING;
            let room = below;
            let opensAbove = false;

            if (below < wanted && above > below) {
              room = above;
              opensAbove = true;
            }

            setAbove(opensAbove);
            // a custom property set through the CSSOM, which the CSP allows
            event.currentTarget.parentElement?.style.setProperty("--menu-room", `${room}px`);
          }

          setExpanded(!expanded);
        }}
      >
        <span class="dropdown-value">{props.optionText(props.selected)}</span>
        <Icon name={arrow} />
      </button>
      <label class="dropdown-label" for={id}>
        {props.label}
      </label>
      {expanded && (
        <>
          <button
            class="dropdown-scrim"
            type="button"
            tabIndex={-1}
            aria-label={strings.action_close}
            onClick={() => setExpanded(false)}
          />
          <div class={menuClasses} role="listbox" aria-labelledby={id}>
            {props.options.map((option, index) => (
              <button
                key={index}
                class="dropdown-item"
                type="button"
                role="option"
                aria-selected={String(option === props.selected)}
                onClick={() => {
                  setExpanded(false);
                  props.onSelect(option);
                }}
              >
                {props.optionText(option)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
