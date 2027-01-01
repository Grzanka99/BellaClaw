/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { strings } from "../../strings";
import { Icon } from "./Icon";

type TInnerScreenHeadProps = {
  onBack: () => void;
  actions?: Child;
  // a screen that is cancelled rather than left gives Back its own icon and label
  backIcon?: string;
  backLabel?: string;
};

// An inner screen's head under the status bar: a tonal round Back, then actions at its end
export function InnerScreenHead({ onBack, actions, backIcon, backLabel }: TInnerScreenHeadProps) {
  const label = backLabel ?? strings.action_back;

  return (
    <header class="inner-screen-head">
      <button class="head-back" type="button" aria-label={label} title={label} onClick={onBack}>
        <Icon name={backIcon ?? "arrow_back"} />
      </button>
      <span class="inner-screen-head-space" />
      {actions}
    </header>
  );
}

// An inner screen's large title, under its head or at the top of its content
export function InnerScreenTitle({ text }: { text: string }) {
  return <h1 class="inner-screen-title loud">{text}</h1>;
}
