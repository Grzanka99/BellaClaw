/** @jsxImportSource hono/jsx/dom */
import { useEffect } from "hono/jsx/dom";
import { strings } from "../../strings";
import { IconButton } from "../components/Buttons";
import { TopBar } from "../components/TopBar";
import { useStateValue } from "../components/useStateValue";
import { SignInColumn } from "./AccountFields";
import { ELinkStep, type LinkState } from "./LinkState";
import {
  ChatOutcome,
  ConfirmLink,
  ConnectChat,
  InvalidLink,
  LinkedChat,
  UnlinkedChat,
  UnusableLink,
} from "./LinkSteps";

// The login link confirmation. onClose: the link no longer waits, so the screen leaves
export function LinkScreen({ state, onClose }: { state: LinkState; onClose: () => void }) {
  const ui = useStateValue(state.uiState);

  useEffect(() => {
    if (ui.isMissing) {
      onClose();
    }
  }, [ui.isMissing]);

  let content = null;

  if (ui.step === ELinkStep.Unusable) {
    content = <UnusableLink ui={ui} state={state} />;
  } else if (ui.step === ELinkStep.Confirm) {
    content = <ConfirmLink ui={ui} state={state} />;
  } else if (ui.step === ELinkStep.Invalid) {
    content = <InvalidLink ui={ui} state={state} />;
  } else if (ui.step === ELinkStep.Linked) {
    content = <LinkedChat ui={ui} state={state} />;
  } else if (ui.step === ELinkStep.Unlinked) {
    content = <UnlinkedChat ui={ui} state={state} />;
  } else if (ui.step === ELinkStep.Connect) {
    content = <ConnectChat ui={ui} state={state} />;
  } else if (ui.step === ELinkStep.AlreadyConnected) {
    content = <ChatOutcome ui={ui} state={state} text={strings.link_already_connected} />;
  } else if (ui.step === ELinkStep.OtherAccount) {
    content = <ChatOutcome ui={ui} state={state} text={strings.link_other_account} />;
  } else if (ui.step === ELinkStep.Connected) {
    content = <ChatOutcome ui={ui} state={state} text={strings.link_connected} />;
  }

  return (
    <div class="screen">
      <TopBar
        title={strings.link_title}
        navigation={
          <IconButton icon="close" label={strings.action_cancel} onClick={() => state.dismiss()} />
        }
      />
      <SignInColumn>{content}</SignInColumn>
    </div>
  );
}
