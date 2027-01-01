/** @jsxImportSource hono/jsx/dom */
import { Icon } from "./Icon";

type TToggleSwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  enabled?: boolean;
};

// Material's switch with a tick in its thumb while on. Inside a label, as a GroupedRow that labels
// its control, a tap anywhere on the label works it
export function ToggleSwitch({ checked, onCheckedChange, enabled }: TToggleSwitchProps) {
  return (
    <span class="toggle-switch">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={String(checked)}
        disabled={enabled === false}
        onChange={(event: Event) => {
          if (event.currentTarget instanceof HTMLInputElement) {
            onCheckedChange(event.currentTarget.checked);
          }
        }}
      />
      <Icon name="check" />
    </span>
  );
}
