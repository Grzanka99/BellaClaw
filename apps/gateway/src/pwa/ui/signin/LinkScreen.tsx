/** @jsxImportSource hono/jsx/dom */
import { useEffect, useRef } from "hono/jsx/dom";
import { strings } from "../../strings";
import { InnerScreenHead, InnerScreenTitle } from "../components/InnerScreenHead";
import { useFitViewport } from "../components/useFitViewport";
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
  const screen = useRef<HTMLDivElement>(null);
  useFitViewport(screen);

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
    <div ref={screen} class="screen fits-viewport">
      <InnerScreenHead
        onBack={() => state.dismiss()}
        backIcon="close"
        backLabel={strings.action_cancel}
      />
      <InnerScreenTitle text={strings.link_title} />
      <SignInColumn>{content}</SignInColumn>
    </div>
  );
}
