/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { strings } from "../../strings";
import { IconButton } from "./Buttons";

// Material's small top app bar with Back before the title and actions after it
export function BackTopBar({
  title,
  onBack,
  actions,
}: {
  title: string;
  onBack: () => void;
  actions?: Child;
}) {
  return (
    <header class="top-bar with-navigation">
      <IconButton icon="arrow_back" label={strings.action_back} onClick={onBack} />
      <h1 class="top-bar-title">{title}</h1>
      {actions}
    </header>
  );
}
