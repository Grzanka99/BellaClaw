/** @jsxImportSource hono/jsx/dom */
import { useRef } from "hono/jsx/dom";
import { strings } from "../../strings";
import { SubmitButton } from "../components/Buttons";
import { InnerScreenHead, InnerScreenTitle } from "../components/InnerScreenHead";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { Form, RequestErrorText, SecretField, SignInColumn, UsernameField } from "./AccountFields";
import type { RegisterState } from "./RegisterState";

export function RegisterScreen({ state, onBack }: { state: RegisterState; onBack: () => void }) {
  const ui = useStateValue(state.uiState);
  const screen = useRef<HTMLDivElement>(null);
  useFitViewport(screen);

  return (
    <div ref={screen} class="screen fits-viewport">
      <InnerScreenHead onBack={onBack} />
      <InnerScreenTitle text={strings.register_title} />
      <SignInColumn>
        <p class="body-large">{strings.register_intro}</p>
        <Form onSubmit={() => state.register()}>
          <UsernameField
            value={ui.username}
            onValueChange={(text) => state.onUsernameChange(text)}
            enabled={!ui.isLoading}
          />
          <SecretField
            value={ui.password}
            onValueChange={(text) => state.onPasswordChange(text)}
            label={strings.label_password}
            autocomplete="new-password"
            enabled={!ui.isLoading}
          />
          <SecretField
            value={ui.activationCode}
            onValueChange={(text) => state.onActivationCodeChange(text)}
            label={strings.label_activation_code}
            autocomplete="one-time-code"
            enabled={!ui.isLoading}
          />
          <RequestErrorText error={ui.error} />
          <SubmitButton
            text={strings.action_create_account}
            submit
            enabled={ui.canRegister}
            isLoading={ui.isLoading}
          />
        </Form>
      </SignInColumn>
    </div>
  );
}
