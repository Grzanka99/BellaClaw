/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useRef } from "hono/jsx/dom";
import { strings } from "../../strings";
import { loginLinkProblemText } from "../components/AccountErrors";
import { OutlinedButton, SubmitButton, TextButton } from "../components/Buttons";
import { InnerScreenTitle } from "../components/InnerScreenHead";
import { Divider } from "../components/ListItem";
import { OutlinedTextField } from "../components/OutlinedTextField";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { Form, RequestErrorText, SecretField, SignInColumn, UsernameField } from "./AccountFields";
import type { SignInState } from "./SignInState";

// Sign-in by password or by a pasted login code; the server is the page's own address
export function SignInScreen({
  state,
  onCreateAccount,
}: {
  state: SignInState;
  onCreateAccount: () => void;
}) {
  const ui = useStateValue(state.uiState);
  const screen = useRef<HTMLDivElement>(null);
  useFitViewport(screen);
  let codeProblem: TOption<string>;

  if (ui.codeProblem !== undefined) {
    codeProblem = loginLinkProblemText(ui.codeProblem);
  }

  return (
    <div ref={screen} class="screen fits-viewport sign-in">
      <InnerScreenTitle text={strings.sign_in_title} />
      <SignInColumn>
        <p class="body-large">{strings.sign_in_intro}</p>
        <Form onSubmit={() => state.signIn()}>
          <UsernameField
            value={ui.username}
            onValueChange={(text) => state.onUsernameChange(text)}
            enabled={!ui.isLoading}
          />
          <SecretField
            value={ui.password}
            onValueChange={(text) => state.onPasswordChange(text)}
            label={strings.label_password}
            autocomplete="current-password"
            enabled={!ui.isLoading}
          />
          <RequestErrorText error={ui.error} />
          <SubmitButton
            text={strings.action_sign_in}
            submit
            enabled={ui.canSignIn}
            isLoading={ui.isLoading}
          />
        </Form>
        <TextButton
          text={strings.action_go_to_create_account}
          onClick={onCreateAccount}
          enabled={!ui.isLoading}
        />
        <Divider />
        <h2 class="title-small">{strings.sign_in_with_chat}</h2>
        <p class="body-medium">{strings.sign_in_with_chat_help}</p>
        <Form onSubmit={() => state.useCode()}>
          <OutlinedTextField
            label={strings.label_login_code}
            value={ui.code}
            onValueChange={(text) => state.onCodeChange(text)}
            error={codeProblem}
            enabled={!ui.isLoading}
          />
          <OutlinedButton text={strings.action_use_code} submit enabled={ui.canUseCode} />
        </Form>
      </SignInColumn>
    </div>
  );
}
