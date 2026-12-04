/** @jsxImportSource hono/jsx/dom */
import { useId, useState } from "hono/jsx/dom";
import { strings } from "../../strings";
import { Icon } from "./Icon";

// the menu opens above its field when less room than this is left below it
const MENU_ROOM = 312;

type TOptionDropdownProps<T> = {
  label: string;
  options: T[];
  selected: T;
  optionText: (option: T) => string;
  onSelect: (option: T) => void;
  enabled?: boolean;
};

// An outlined, read-only dropdown that picks one of options: the field shows the selected option,
// a tap opens the options' menu under it, or over it when the room below is short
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
        aria-expanded={expanded}
        onClick={(event: MouseEvent) => {
          if (event.currentTarget instanceof HTMLElement) {
            const field = event.currentTarget.getBoundingClientRect();
            setAbove(window.innerHeight - field.bottom < MENU_ROOM && field.top > MENU_ROOM);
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
                aria-selected={option === props.selected}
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
