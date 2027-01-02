/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useRef, useState } from "hono/jsx/dom";
import { disappearsAt, doneCount, isFinished, type TTodoList } from "../../model/TodoList";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { formatEndTime } from "../components/TimeFormat";
import { EMPHASIZED } from "./FoldingCard";

// the ring around the list mark: a 40 box with a 4 wide stroke
const RING_RADIUS = 18;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

// a swipe past this share of the pill's width dismisses it
const DISMISS_SHARE = 0.4;

// "Until today 20:00"; once finished, "Done" and when it disappears. Undefined for an open list
// that never ends
function pillSubtitle(list: TTodoList): TOption<string> {
  const end = disappearsAt(list);

  if (isFinished(list) && end !== undefined) {
    return strings.list_done_disappears(formatEndTime(end));
  }

  if (list.endsAt !== undefined) {
    return strings.list_until(formatEndTime(list.endsAt));
  }

  return undefined;
}

// The account's lists under BellaClaw's bar: the first of lists with its progress ring, its end and
// its count, and "+N" for the others. Green once every item is ticked; then a swipe either way
// dismisses it. A tap opens it
export function ListPill({
  lists,
  onDismiss,
  onOpen,
}: {
  lists: TTodoList[];
  onDismiss: (list: TTodoList) => void;
  onOpen: (listId: string) => void;
}) {
  const list = lists[0];

  if (list === undefined) {
    return null;
  }

  return (
    <Pill
      key={`${list.id}-${isFinished(list)}`}
      list={list}
      others={lists.length - 1}
      onDismiss={() => onDismiss(list)}
      onOpen={() => onOpen(list.id)}
    />
  );
}

function Pill({
  list,
  others,
  onDismiss,
  onOpen,
}: {
  list: TTodoList;
  others: number;
  onDismiss: () => void;
  onOpen: () => void;
}) {
  const pill = useRef<HTMLButtonElement>(null);
  // the swipe under way; swiped: the last gesture moved the pill
  const [swipe] = useState<{
    current: TOption<{ pointerId: number; startX: number; dx: number }>;
    swiped: boolean;
  }>(() => ({ current: undefined, swiped: false }));
  const finished = isFinished(list);
  const done = doneCount(list);
  const subtitle = pillSubtitle(list);
  let mark = (
    <span class="pill-ring">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle class="pill-ring-track" cx="20" cy="20" r={RING_RADIUS} />
        <circle
          class="pill-ring-progress"
          cx="20"
          cy="20"
          r={RING_RADIUS}
          stroke-dasharray={`${(RING_LENGTH * done) / Math.max(list.items.length, 1)} ${RING_LENGTH}`}
        />
      </svg>
      <Icon name="checklist" />
    </span>
  );

  if (finished) {
    mark = (
      <span class="pill-done">
        <Icon name="check" />
      </span>
    );
  }

  let classes = "list-pill";

  if (finished) {
    classes += " finished";
  }

  const settle = (element: HTMLElement, dx: number) => {
    if (Math.abs(dx) < element.offsetWidth * DISMISS_SHARE) {
      element.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
        duration: 200,
        easing: EMPHASIZED,
      });
      element.style.transform = "";
      return;
    }

    const away = Math.sign(dx) * element.offsetWidth * 1.2;
    element.animate(
      [{ transform: `translateX(${dx}px)` }, { transform: `translateX(${away}px)` }],
      {
        duration: 200,
        easing: EMPHASIZED,
        fill: "forwards",
      },
    ).onfinish = onDismiss;
  };

  return (
    <div class="list-pill-slot">
      <button
        ref={pill}
        class={classes}
        type="button"
        onClick={() => {
          // a swipe ends in a click, which is no tap
          if (!swipe.swiped) {
            onOpen();
          }
        }}
        onPointerDown={(event: PointerEvent) => {
          swipe.swiped = false;

          if (finished) {
            swipe.current = { pointerId: event.pointerId, startX: event.clientX, dx: 0 };
          }
        }}
        onPointerMove={(event: PointerEvent) => {
          const current = swipe.current;
          const element = pill.current;

          if (current === undefined || current.pointerId !== event.pointerId || element === null) {
            return;
          }

          current.dx = event.clientX - current.startX;

          if (Math.abs(current.dx) > 8) {
            swipe.swiped = true;
            element.setPointerCapture(event.pointerId);
          }

          element.style.transform = `translateX(${current.dx}px)`;
        }}
        onPointerUp={() => {
          const current = swipe.current;
          const element = pill.current;
          swipe.current = undefined;

          if (current !== undefined && element !== null) {
            settle(element, current.dx);
          }
        }}
        onPointerCancel={() => {
          const current = swipe.current;
          const element = pill.current;
          swipe.current = undefined;

          if (current !== undefined && element !== null) {
            settle(element, 0);
          }
        }}
      >
        {mark}
        <span class="pill-text">
          <span class="pill-name">{list.name}</span>
          {subtitle !== undefined && <span class="pill-subtitle">{subtitle}</span>}
        </span>
        <span class="pill-count">{strings.list_count(done, list.items.length)}</span>
        {others > 0 && <span class="pill-more">{strings.list_more(others)}</span>}
        <Icon name="keyboard_arrow_right" />
      </button>
    </div>
  );
}
