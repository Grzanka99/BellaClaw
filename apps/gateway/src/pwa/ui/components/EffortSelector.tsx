/** @jsxImportSource hono/jsx/dom */
import type { EEffort } from "../../model/Models";
import { EFFORT_LABELS } from "./Labels";

// One chip per effort of efforts, wrapping onto more lines when they do not fit the width
export function EffortSelector({
  efforts,
  selected,
  onSelect,
}: {
  efforts: EEffort[];
  selected: EEffort;
  onSelect: (effort: EEffort) => void;
}) {
  return (
    <div class="filter-chips">
      {efforts.map((effort) => (
        <button
          class="filter-chip"
          type="button"
          aria-pressed={String(effort === selected)}
          onClick={() => onSelect(effort)}
        >
          {EFFORT_LABELS[effort]}
        </button>
      ))}
    </div>
  );
}
