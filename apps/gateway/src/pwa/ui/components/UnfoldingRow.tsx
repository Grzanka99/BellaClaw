/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { Icon } from "./Icon";

type TUnfoldingRowProps = {
  title: string;
  value: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  children: Child;
};

// A row in GroupedRows that unfolds in place: its title with the value under it, and a chevron.
// While expanded, the value gives way to the children under the head, the row takes a deeper tone,
// and the rows under it slide with its height. Folding keeps the children in view while the row
// closes over them, and a fold or unfold that is interrupted turns round from where it is
export function UnfoldingRow({
  title,
  value,
  expanded,
  onExpandedChange,
  children,
}: TUnfoldingRowProps) {
  let classes = "grouped-row unfolding-row";

  if (expanded) {
    classes += " open";
  }

  return (
    <div class={classes}>
      <button
        class="unfolding-head"
        type="button"
        aria-expanded={String(expanded)}
        onClick={() => onExpandedChange(!expanded)}
      >
        <span class="grouped-row-text">
          <span class="grouped-row-title">{title}</span>
          <span class="unfolding-value">
            <span class="grouped-row-supporting">{value}</span>
          </span>
        </span>
        <Icon name="expand_more" />
      </button>
      <div class="unfolding-fold">
        <div>
          <div class="unfolding-content">{children}</div>
        </div>
      </div>
    </div>
  );
}
