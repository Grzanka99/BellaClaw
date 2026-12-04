/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useId } from "hono/jsx/dom";

type TOutlinedTextFieldProps = {
  label: string;
  value: string;
  onValueChange: (text: string) => void;
  enabled?: boolean;
  // shown under the field in the error colour, which marks the field too
  error?: TOption<string>;
  type?: "text" | "password";
  autocomplete?: string;
  name?: string;
  readOnly?: boolean;
};

// Material's outlined text field: the label sits inside while the field is empty and unfocused,
// on the outline otherwise
export function OutlinedTextField(props: TOutlinedTextFieldProps) {
  const id = useId();
  let classes = "text-field";

  if (props.error !== undefined) {
    classes += " error";
  }

  let supporting = null;
  let describedBy: TOption<string>;

  if (props.error !== undefined) {
    describedBy = `${id}-error`;
    supporting = (
      <p class="text-field-supporting" id={describedBy}>
        {props.error}
      </p>
    );
  }

  return (
    <div class={classes}>
      <div class="text-field-box">
        <input
          id={id}
          class="text-field-input"
          type={props.type ?? "text"}
          name={props.name}
          value={props.value}
          placeholder=" "
          disabled={props.enabled === false}
          readOnly={props.readOnly === true}
          autocomplete={props.autocomplete ?? "off"}
          autocapitalize="none"
          autocorrect="off"
          spellcheck={false}
          aria-invalid={props.error !== undefined}
          aria-describedby={describedBy}
          onInput={(event) => {
            if (event.currentTarget instanceof HTMLInputElement) {
              props.onValueChange(event.currentTarget.value);
            }
          }}
        />
        <label class="text-field-label" for={id}>
          {props.label}
        </label>
      </div>
      {supporting}
    </div>
  );
}
