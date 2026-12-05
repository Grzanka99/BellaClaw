/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import type { TAccountError } from "../../model/Account";
import { strings } from "../../strings";
import { accountErrorText } from "../components/AccountErrors";
import { OutlinedTextField } from "../components/OutlinedTextField";

// The scrolling column every sign-in screen lays its content in
export function SignInColumn({ children }: { children: Child }) {
  return <div class="screen-content sign-in-column">{children}</div>;
}

// Fields and the button that sends them, so Enter sends them and a password manager sees them. The
// form lays out no box of its own, so its children sit in the column's spacing
export function Form({ onSubmit, children }: { onSubmit: () => void; children: Child }) {
  return (
    <form
      class="contents"
      onSubmit={(event: Event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

type TFieldProps = {
  value: string;
  onValueChange: (text: string) => void;
  enabled: boolean;
};

export function UsernameField(props: TFieldProps) {
  return (
    <OutlinedTextField
      {...props}
      label={strings.label_username}
      name="username"
      autocomplete="username"
    />
  );
}

// A hidden field, for the password and the activation code. autocomplete: the password's role for
// a password manager; one-time-code for the activation code, as iPhone offers a password for any
// hidden field marked off
export function SecretField(props: TFieldProps & { label: string; autocomplete: string }) {
  return <OutlinedTextField {...props} type="password" />;
}

// a request's failure
export function RequestErrorText({ error }: { error: TOption<TAccountError> }) {
  if (error === undefined) {
    return null;
  }

  return (
    <p class="body-medium error-text" role="alert">
      {accountErrorText(error)}
    </p>
  );
}
