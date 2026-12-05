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
  // a multi-line field of at least this many lines, which grows with its text
  minLines?: number;
  // shown in the empty field once it is focused
  placeholder?: string;
  // shown under the field when there is no error
  supporting?: string;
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
  } else if (props.supporting !== undefined) {
    describedBy = `${id}-supporting`;
    supporting = (
      <p class="text-field-supporting help" id={describedBy}>
        {props.supporting}
      </p>
    );
  }

  const label = (
    <label class="text-field-label" for={id}>
      {props.label}
    </label>
  );

  if (props.minLines !== undefined) {
    return (
      <div class={classes}>
        <div class="text-field-box">
          <textarea
            id={id}
            class="text-field-input multiline"
            rows={props.minLines}
            name={props.name}
            value={props.value}
            placeholder={props.placeholder ?? " "}
            disabled={props.enabled === false}
            readOnly={props.readOnly === true}
            aria-invalid={props.error !== undefined}
            aria-describedby={describedBy}
            onInput={(event) => {
              if (event.currentTarget instanceof HTMLTextAreaElement) {
                props.onValueChange(event.currentTarget.value);
              }
            }}
          />
          {label}
        </div>
        {supporting}
      </div>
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
        {label}
      </div>
      {supporting}
    </div>
  );
}
