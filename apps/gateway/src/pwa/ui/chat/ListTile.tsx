/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useLayoutEffect, useRef } from "hono/jsx/dom";
import { disappearsAt, doneCount, isFinished, type TTodoList } from "../../model/TodoList";
import { strings } from "../../strings";
import { formatEndTime } from "../components/TimeFormat";
import { useSwipeDismiss } from "./SwipeDismiss";

// "Until today 20:00"; once finished, "Done" and when it disappears. Undefined for an open list
// that never ends
function tileSubtitle(list: TTodoList): TOption<string> {
  const end = disappearsAt(list);

  if (isFinished(list) && end !== undefined) {
    return strings.list_done_disappears(formatEndTime(end));
  }

  if (list.endsAt !== undefined) {
    return strings.list_until(formatEndTime(list.endsAt));
  }

  return undefined;
}

// The first of the account's lists in the live block: its progress ring with the count, its name
// and end, and "+N" for the others. Green once every item is ticked; then a swipe either way
// dismisses it. A tap opens it
export function ListTile({
  list,
  others,
  onOpen,
  onDismiss,
}: {
  list: TTodoList;
  others: number;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const tile = useRef<HTMLButtonElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const finished = isFinished(list);
  const swipe = useSwipeDismiss(tile, finished, onDismiss);
  const done = doneCount(list);
  const total = list.items.length;
  const subtitle = tileSubtitle(list);
  let share = 0;

  if (total > 0) {
    share = done / total;
  }

  // the ring's share, set on the element: the page allows no inline styles
  useLayoutEffect(() => {
    ring.current?.style.setProperty("--share", String(share));
  }, [share]);

  let classes = "live-tile list-tile";

  if (finished) {
    classes += " finished";
  }

  return (
    <button
      ref={tile}
      class={classes}
      type="button"
      aria-label={`${list.name}, ${strings.list_progress(done, total)}`}
      onClick={() => {
        // a swipe ends in a click, which is no tap
        if (!swipe.wasSwipe()) {
          onOpen();
        }
      }}
      {...swipe.handlers}
    >
      <span ref={ring} class="list-ring" aria-hidden="true">
        {strings.list_count(done, total)}
      </span>
      <span class="live-tile-text">
        <span class="live-tile-name emph">{list.name}</span>
        {subtitle !== undefined && <span class="live-tile-small">{subtitle}</span>}
      </span>
      {others > 0 && (
        <span class="list-more" aria-hidden="true">
          {strings.list_more(others)}
        </span>
      )}
    </button>
  );
}
