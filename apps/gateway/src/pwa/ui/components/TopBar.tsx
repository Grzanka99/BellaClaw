/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { strings } from "../../strings";
import { IconButton } from "./Buttons";

type TTopBarProps = { title: string; navigation?: Child; actions?: Child };

// Material's small top app bar: the title, with the navigation icon before it and actions after
export function TopBar({ title, navigation, actions }: TTopBarProps) {
  let classes = "top-bar";

  if (navigation !== undefined) {
    classes += " with-navigation";
  }

  return (
    <header class={classes}>
      {navigation}
      <h1 class="top-bar-title">{title}</h1>
      {actions}
    </header>
  );
}

// a top bar with the title and Back
export function BackTopBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <TopBar
      title={title}
      navigation={<IconButton icon="arrow_back" label={strings.action_back} onClick={onBack} />}
    />
  );
}
