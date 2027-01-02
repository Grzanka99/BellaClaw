/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { Icon } from "./Icon";

// A group of rows, 3 px apart, with 18 px under it; the group's outer corners are round
export function GroupedRows({ children }: { children: Child }) {
  return <div class="grouped-rows">{children}</div>;
}

type TGroupedRowProps = {
  title: string;
  icon?: string;
  supporting?: Child;
  trailing?: Child;
  // the full width under the rest, as a segmented choice
  below?: Child;
  // a row with onClick is a button
  onClick?: () => void;
  // the row is the label of the control in trailing, as a switch: a tap anywhere works it
  labelsControl?: boolean;
  enabled?: boolean;
};

// A row in GroupedRows: an icon on a round badge, the title with supporting text under it, and
// trailing at its end
export function GroupedRow(props: TGroupedRowProps) {
  const content = (
    <>
      <span class="grouped-row-main">
        {props.icon !== undefined && (
          <span class="grouped-row-badge">
            <Icon name={props.icon} />
          </span>
        )}
        <span class="grouped-row-text">
          <span class="grouped-row-title">{props.title}</span>
          {props.supporting !== undefined && (
            <span class="grouped-row-supporting">{props.supporting}</span>
          )}
        </span>
        {props.trailing}
      </span>
      {props.below}
    </>
  );

  if (props.onClick !== undefined) {
    return (
      <button
        class="grouped-row clickable"
        type="button"
        disabled={props.enabled === false}
        onClick={props.onClick}
      >
        {content}
      </button>
    );
  }

  if (props.labelsControl === true) {
    return (
      // biome-ignore lint/a11y/noLabelWithoutControl: the control comes in trailing
      <label class="grouped-row clickable">{content}</label>
    );
  }

  return <div class="grouped-row">{content}</div>;
}
