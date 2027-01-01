/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { flushSync, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { isUnsaved, type TTodoItem } from "../../model/TodoList";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { keepRendered } from "../components/keepRendered";
import { motionSpec } from "../theme/MotionSpec";
import type { TItemEdit } from "./ListsState";
import type { TShownRow } from "./ShownRows";

// a finger moves this far before a swipe or a drag starts, as Compose's touch slop
const TOUCH_SLOP = 8;
// a swipe released this far from its start deletes the item, as SwipeToDismissBox's threshold
const DISMISS_DISTANCE = 56;

// The events of the lists screen
export type TListsEvents = {
  onSelect: (listId: string) => void;
  onToggle: (item: TTodoItem) => void;
  onStartEdit: (item: TTodoItem) => void;
  onEditChange: (text: string) => void;
  onCommitEdit: () => void;
  onDelete: (item: TTodoItem) => void;
  onAddDraftChange: (text: string) => void;
  onAdd: () => void;
  onOpenRename: () => void;
  onRenameChange: (text: string) => void;
  onConfirmRename: () => void;
  onOpenDelete: () => void;
  onConfirmDelete: () => void;
  onDismissDialog: () => void;
};

// An item: its tick, its text (a tap edits it in place; Done or leaving the field saves it) and a
// handle to drag it. A swipe either way deletes it. isFirst and isLast round its outer corners; a
// ticked row is a pill. The dragged row is drawn dragOffset off its place, above the others; the
// drag follows the pointer anywhere on the page. An item the server has not answered yet, or whose
// row is closing, takes no tick, swipe or drag
export function ItemRow({
  row,
  isFirst,
  isLast,
  edit,
  isDragged,
  dragOffset,
  events,
  onDragStart,
  onDrag,
  onDragEnd,
}: {
  row: TShownRow;
  isFirst: boolean;
  isLast: boolean;
  edit: TOption<TItemEdit>;
  isDragged: boolean;
  dragOffset: number;
  events: TListsEvents;
  onDragStart: () => void;
  onDrag: (dy: number) => void;
  onDragEnd: () => void;
}) {
  const item = row.item;
  const slot = useRef<HTMLDivElement>(null);
  // the face of the row, which a swipe slides
  const front = useRef<HTMLDivElement>(null);
  // the swipe under way; swiped: the last gesture was a swipe, so its click is no tap
  const [swipe] = useState<{
    current: TOption<{ pointerId: number; startX: number; startY: number; dx: number }>;
    isSwiping: boolean;
    swiped: boolean;
  }>(() => ({ current: undefined, isSwiping: false, swiped: false }));

  // a row back after a refused delete sits in place again
  useLayoutEffect(() => {
    if (!row.isLeaving) {
      for (const animation of front.current?.getAnimations() ?? []) {
        animation.cancel();
      }
    }
  }, [row.isLeaving]);

  // a custom transform set through the CSSOM, which the CSP allows
  useLayoutEffect(() => {
    const element = slot.current;

    if (element === null) {
      return;
    }

    if (isDragged) {
      element.style.transform = `translateY(${dragOffset}px)`;
    } else {
      element.style.transform = "";
    }
  }, [isDragged, dragOffset]);

  const settle = (dx: number) => {
    const element = front.current;
    swipe.current = undefined;
    swipe.isSwiping = false;

    if (element === null) {
      return;
    }

    // the animations hold the row where it goes, so a row back after a refused delete sits in place
    element.style.transform = "";

    if (Math.abs(dx) < DISMISS_DISTANCE) {
      element.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
        ...motionSpec("--spatial-fast"),
      });
      return;
    }

    const away = Math.sign(dx) * element.offsetWidth;
    element.animate(
      [{ transform: `translateX(${dx}px)` }, { transform: `translateX(${away}px)` }],
      {
        ...motionSpec("--spatial-fast"),
        fill: "forwards",
      },
    ).onfinish = () => events.onDelete(item);
  };

  const unsaved = isUnsaved(item) || row.isLeaving;

  const startDrag = (event: PointerEvent) => {
    const pointerId = event.pointerId;
    const startY = event.clientY;
    let lastY = startY;
    let isDragging = false;
    event.preventDefault();

    const onMove = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) {
        return;
      }

      if (!isDragging && Math.abs(moved.clientY - startY) > TOUCH_SLOP) {
        isDragging = true;
        onDragStart();
      }

      if (isDragging) {
        onDrag(moved.clientY - lastY);
        lastY = moved.clientY;
      }
    };
    const onEnd = (ended: PointerEvent) => {
      if (ended.pointerId !== pointerId) {
        return;
      }

      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);

      if (isDragging) {
        onDragEnd();
      }
    };

    // on the window, as the row's element may move in the page while it is dragged
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  let slotClasses = "list-row-slot";

  if (isDragged) {
    slotClasses += " dragged";
  }

  if (isFirst) {
    slotClasses += " first";
  }

  if (isLast) {
    slotClasses += " last";
  }

  if (item.done) {
    slotClasses += " done";
  }

  let text = (
    <button
      class="list-row-text"
      type="button"
      disabled={row.isLeaving}
      onClick={() => {
        // the editor is drawn and focused in the tap's own handler, else iPhone shows no keyboard
        flushSync(() => events.onStartEdit(item));
        slot.current?.querySelector<HTMLInputElement>(".list-row-edit")?.focus();
      }}
    >
      <span>{item.text}</span>
    </button>
  );

  if (edit !== undefined) {
    text = <EditField text={edit.text} events={events} />;
  }

  return (
    <div ref={slot} class={slotClasses} data-key={row.key}>
      <span class="list-row-behind" aria-hidden="true">
        <Icon name="delete" />
      </span>
      <div
        ref={front}
        class="list-row"
        onPointerDown={(event: PointerEvent) => {
          if (edit === undefined && !isDragged && !unsaved && swipe.current === undefined) {
            swipe.swiped = false;
            swipe.current = {
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              dx: 0,
            };
          }
        }}
        onPointerMove={(event: PointerEvent) => {
          const current = swipe.current;
          const element = front.current;

          if (current === undefined || current.pointerId !== event.pointerId || element === null) {
            return;
          }

          current.dx = event.clientX - current.startX;

          if (
            !swipe.isSwiping &&
            Math.abs(current.dx) > TOUCH_SLOP &&
            Math.abs(current.dx) > Math.abs(event.clientY - current.startY)
          ) {
            swipe.isSwiping = true;
            swipe.swiped = true;
            element.setPointerCapture(event.pointerId);
          }

          if (swipe.isSwiping) {
            element.style.transform = `translateX(${current.dx}px)`;
          }
        }}
        onPointerUp={(event: PointerEvent) => {
          const current = swipe.current;

          if (current?.pointerId !== event.pointerId) {
            return;
          }

          if (swipe.isSwiping) {
            settle(current.dx);
          } else {
            swipe.current = undefined;
          }
        }}
        onPointerCancel={() => {
          if (swipe.isSwiping) {
            settle(0);
          } else {
            swipe.current = undefined;
          }
        }}
        onClickCapture={(event: MouseEvent) => {
          // a swipe ends in a click on what it started on, which is no tap
          if (swipe.swiped) {
            swipe.swiped = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <input
          class="list-tick"
          type="checkbox"
          checked={item.done}
          disabled={unsaved}
          aria-label={item.text}
          onChange={(event: Event) => {
            keepRendered(event);
            events.onToggle(item);
          }}
        />
        {text}
        <button
          class="list-row-handle"
          type="button"
          aria-label={strings.list_reorder}
          title={strings.list_reorder}
          onPointerDown={(event: PointerEvent) => {
            event.stopPropagation();

            if (!unsaved) {
              startDrag(event);
            }
          }}
        >
          <Icon name="drag_handle" />
        </button>
      </div>
    </div>
  );
}

// The field to add an item, fixed at the bottom above the keyboard, and its button; while something
// is typed both round off and the button fills. Done or the button adds the item and keeps the
// field open for the next
export function AddBar({
  draft,
  onDraftChange,
  onAdd,
}: {
  draft: string;
  onDraftChange: (text: string) => void;
  onAdd: () => void;
}) {
  let classes = "list-add-bar";

  if (draft.trim() !== "") {
    classes += " typing";
  }

  return (
    <div class={classes}>
      <label class="list-add-field">
        <input
          class="list-text-field body-large"
          type="text"
          value={draft}
          placeholder={strings.list_add}
          enterkeyhint="done"
          autocapitalize="sentences"
          autocomplete="off"
          onInput={(event: InputEvent) => {
            if (event.currentTarget instanceof HTMLInputElement) {
              onDraftChange(event.currentTarget.value);
            }
          }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onAdd();
            }
          }}
        />
      </label>
      <button
        class="list-add-button"
        type="button"
        aria-label={strings.list_add_button}
        title={strings.list_add_button}
        // the field keeps the keyboard open for the next item
        onPointerDown={(event: PointerEvent) => event.preventDefault()}
        onClick={onAdd}
      >
        <Icon name="add" />
      </button>
    </div>
  );
}

// the item's text being edited; leaving it saves like Done
function EditField({ text, events }: { text: string; events: TListsEvents }) {
  return (
    <input
      class="list-text-field list-row-edit"
      type="text"
      value={text}
      enterkeyhint="done"
      autocapitalize="sentences"
      autocomplete="off"
      onInput={(event: InputEvent) => {
        if (event.currentTarget instanceof HTMLInputElement) {
          events.onEditChange(event.currentTarget.value);
        }
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Enter") {
          event.preventDefault();
          events.onCommitEdit();
        }
      }}
      onBlur={() => events.onCommitEdit()}
    />
  );
}
