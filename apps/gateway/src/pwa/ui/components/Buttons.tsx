/** @jsxImportSource hono/jsx/dom */
import { Icon } from "./Icon";

type TButtonProps = {
  text: string;
  onClick?: () => void;
  enabled?: boolean;
  // a form's button: submits it
  submit?: boolean;
};

// Material's filled, tonal, outlined and text buttons, full width as every sign-in form lays them out
function MaterialButton({
  text,
  onClick,
  enabled,
  submit,
  variant,
}: TButtonProps & { variant: string }) {
  let type: "button" | "submit" = "button";

  if (submit === true) {
    type = "submit";
  }

  return (
    <button class={`button ${variant}`} type={type} disabled={enabled === false} onClick={onClick}>
      {text}
    </button>
  );
}

export function TonalButton(props: TButtonProps) {
  return <MaterialButton {...props} variant="tonal" />;
}

export function OutlinedButton(props: TButtonProps) {
  return <MaterialButton {...props} variant="outlined" />;
}

export function TextButton(props: TButtonProps) {
  return <MaterialButton {...props} variant="text" />;
}

export function Spinner() {
  return <span class="spinner" role="progressbar" aria-busy="true" />;
}

// The main action of a form; a spinner replaces its label while isLoading
export function SubmitButton({
  text,
  onClick,
  enabled,
  submit,
  isLoading,
}: TButtonProps & { isLoading: boolean }) {
  let type: "button" | "submit" = "button";

  if (submit === true) {
    type = "submit";
  }

  let content = <>{text}</>;

  if (isLoading) {
    content = <Spinner />;
  }

  return (
    <button
      class="button filled"
      type={type}
      disabled={enabled === false || isLoading}
      aria-label={text}
      onClick={onClick}
    >
      {content}
    </button>
  );
}

type TIconButtonProps = { icon: string; label: string; onClick: () => void };

export function IconButton({ icon, label, onClick }: TIconButtonProps) {
  return (
    <button class="icon-button" type="button" aria-label={label} title={label} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}
