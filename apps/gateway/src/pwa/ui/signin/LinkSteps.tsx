/** @jsxImportSource hono/jsx/dom */
import { useState } from "hono/jsx/dom";
import { isIPhone } from "../../Device";
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";
import { loginLinkProblemText } from "../components/AccountErrors";
import { OutlinedButton, SubmitButton, TextButton } from "../components/Buttons";
import { Divider } from "../components/ListItem";
import { OutlinedTextField } from "../components/OutlinedTextField";
import { Form, RequestErrorText, SecretField, UsernameField } from "./AccountFields";
import type { LinkState, TAppLinkOffer, TLinkUiState } from "./LinkState";

// The content of each step of the link confirmation.

type TStepProps = { ui: TLinkUiState; state: LinkState };

export function UnusableLink({ ui, state }: TStepProps) {
  return (
    <>
      <p class="body-large">{strings.link_unusable}</p>
      {ui.problem !== undefined && (
        <p class="body-medium error-text">{loginLinkProblemText(ui.problem)}</p>
      )}
      <CloseButton state={state} text={strings.action_close} />
    </>
  );
}

// The server is shown before anything is sent, and the chat before anything signs in or connects:
// a link can come from anyone. A link of the !app page also offers the Android app, or on an
// iPhone the code for the Home Screen app.
export function ConfirmLink({ ui, state }: TStepProps) {
  return (
    <>
      <p class="body-large">{strings.link_confirm}</p>
      <ServerName serverUrl={ui.serverUrl} />
      <p class="body-medium">{strings.link_confirm_help}</p>
      <RequestErrorText error={ui.error} />
      <SubmitButton
        text={strings.action_continue}
        onClick={() => state.check()}
        isLoading={ui.isLoading}
      />
      <CloseButton state={state} text={strings.action_cancel} />
      {ui.appLink !== undefined && <AppLinkOffer offer={ui.appLink} />}
    </>
  );
}

// The Android app, by its intent link or by the code to paste; on an iPhone, the code for the Home
// Screen app, which shares no cookies with Safari
function AppLinkOffer({ offer }: { offer: TAppLinkOffer }) {
  const [copied, setCopied] = useState(false);
  let copyText = webStrings.app_link_copy;

  if (copied) {
    copyText = webStrings.app_link_copied;
  }

  let title = webStrings.app_link_title;
  let intro = (
    <>
      <p class="body-medium">{webStrings.app_link_text}</p>
      <a class="button tonal" href={offer.openLink}>
        {webStrings.app_link_open}
      </a>
      <p class="body-medium">{webStrings.app_link_code_text}</p>
    </>
  );

  if (isIPhone()) {
    title = webStrings.home_screen_link_title;
    intro = <p class="body-medium">{webStrings.home_screen_link_text}</p>;
  }

  return (
    <>
      <Divider />
      <h2 class="title-small">{title}</h2>
      {intro}
      <OutlinedTextField
        label={webStrings.app_link_code}
        value={offer.code}
        onValueChange={() => {}}
        readOnly
      />
      <OutlinedButton
        text={copyText}
        onClick={async () => {
          await navigator.clipboard.writeText(offer.code);
          setCopied(true);
        }}
      />
    </>
  );
}

export function InvalidLink({ state }: TStepProps) {
  return (
    <>
      <p class="body-large">{strings.link_invalid}</p>
      <CloseButton state={state} text={strings.action_close} />
    </>
  );
}

export function LinkedChat({ ui, state }: TStepProps) {
  return (
    <>
      <ServerName serverUrl={ui.serverUrl} />
      <p class="body-large">{strings.link_linked(ui.chat, ui.accountName)}</p>
      <RequestErrorText error={ui.error} />
      <SubmitButton
        text={strings.action_sign_in}
        onClick={() => state.signInLinked()}
        isLoading={ui.isLoading}
      />
    </>
  );
}

export function ConnectChat({ ui, state }: TStepProps) {
  return (
    <>
      <ServerName serverUrl={ui.serverUrl} />
      <p class="body-large">{strings.link_connect(ui.chat, ui.accountName)}</p>
      <RequestErrorText error={ui.error} />
      <SubmitButton
        text={strings.action_connect}
        onClick={() => state.connect()}
        isLoading={ui.isLoading}
      />
      <CloseButton state={state} text={strings.action_cancel} />
    </>
  );
}

// A step past the connect offer with nothing left to do: text takes the chat and the signed-in
// account
export function ChatOutcome({
  ui,
  state,
  text,
}: TStepProps & { text: (chat: string, account: string) => string }) {
  return (
    <>
      <ServerName serverUrl={ui.serverUrl} />
      <p class="body-large">{text(ui.chat, ui.accountName)}</p>
      <SubmitButton text={strings.action_done} onClick={() => state.dismiss()} isLoading={false} />
    </>
  );
}

export function UnlinkedChat({ ui, state }: TStepProps) {
  let submitText = strings.action_sign_in;
  let switchText = strings.action_create_account;
  let passwordRole = "current-password";

  if (ui.createAccount) {
    submitText = strings.action_create_account;
    switchText = strings.action_i_have_account;
    passwordRole = "new-password";
  }

  return (
    <>
      <ServerName serverUrl={ui.serverUrl} />
      <p class="body-large">{strings.link_unlinked(ui.chat)}</p>
      <Form onSubmit={() => state.submitAccount()}>
        <UsernameField
          value={ui.username}
          onValueChange={(text) => state.onUsernameChange(text)}
          enabled={!ui.isLoading}
        />
        <SecretField
          value={ui.password}
          onValueChange={(text) => state.onPasswordChange(text)}
          label={strings.label_password}
          autocomplete={passwordRole}
          enabled={!ui.isLoading}
        />
        <RequestErrorText error={ui.error} />
        <SubmitButton
          text={submitText}
          submit
          enabled={ui.canSubmitAccount}
          isLoading={ui.isLoading}
        />
      </Form>
      <TextButton
        text={switchText}
        onClick={() => state.onCreateAccountChange(!ui.createAccount)}
        enabled={!ui.isLoading}
      />
    </>
  );
}

function ServerName({ serverUrl }: { serverUrl: string }) {
  return <p class="title-medium primary-text">{serverUrl}</p>;
}

function CloseButton({ state, text }: { state: LinkState; text: string }) {
  return <OutlinedButton text={text} onClick={() => state.dismiss()} />;
}
