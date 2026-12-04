/** @jsxImportSource hono/jsx/dom */
import { strings } from "../../strings";
import { SubmitButton } from "../components/Buttons";
import { BackTopBar } from "../components/TopBar";
import { useStateValue } from "../components/useStateValue";
import { Form, RequestErrorText, SecretField, SignInColumn, UsernameField } from "./AccountFields";
import type { RegisterState } from "./RegisterState";

export function RegisterScreen({ state, onBack }: { state: RegisterState; onBack: () => void }) {
  const ui = useStateValue(state.uiState);

  return (
    <div class="screen">
      <BackTopBar title={strings.register_title} onBack={onBack} />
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
            autocomplete="off"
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
