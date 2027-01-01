/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import {
  disappearsAt,
  doneCount,
  isFinished,
  isUnsaved,
  type TTodoList,
} from "../../model/TodoList";
import { strings } from "../../strings";
import { accountErrorText } from "../components/AccountErrors";
import { IconButton, TextButton } from "../components/Buttons";
import { InnerScreenHead } from "../components/InnerScreenHead";
import { OutlinedTextField } from "../components/OutlinedTextField";
import { SegmentedChoice } from "../components/SegmentedChoice";
import { formatEndTime } from "../components/TimeFormat";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { AddBar, ItemRow, type TListsEvents } from "./ListRows";
import { EListDialog, type ListsState, type TListsUiState } from "./ListsState";
import { ReorderState } from "./Reorder";
import { closed, nextShownRows, opened, shownRows, type TShownRow } from "./ShownRows";

// rows are this far apart; a row that opens or closes takes one gap along
const ROW_GAP = 3;
// and segments
const SEGMENT_GAP = 4;
// segments narrower than this join into one bar
const NARROWEST_SEGMENT = 12;
// a new count grows out of a smaller, clear one
const POP_FROM = 0.6;

// A motion token of motion.css as Web Animations timing: its duration and spring curve. The served
// CSS is minified, so a duration may come in seconds
function motion(name: string): { duration: number; easing: string } {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const space = value.search(/\s/);
  const time = value.slice(0, space);
  let duration = Number.parseFloat(time);

  if (!time.endsWith("ms")) {
    duration *= 1000;
  }

  return { duration, easing: value.slice(space).trim() };
}

// A row, closed and open: its height, paddings and one gap, so the rows after it slide instead of
// jumping. A segment: its share of the width and one gap
function frames(element: HTMLElement): [Keyframe, Keyframe] {
  if (element.classList.contains("list-segment")) {
    return [
      { flexGrow: "0.001", marginRight: `${-SEGMENT_GAP}px` },
      { flexGrow: "1", marginRight: "0px" },
    ];
  }

  const computed = getComputedStyle(element);

  return [
    { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: `${-ROW_GAP}px` },
    {
      height: `${element.getBoundingClientRect().height}px`,
      paddingTop: computed.paddingTop,
      paddingBottom: computed.paddingBottom,
      marginBottom: "0px",
    },
  ];
}

// Opens or closes element, from where it is if it is moving, else from closed or open; its content
// stays in place, clipped, and fades
function turn(element: HTMLElement, toOpen: boolean, onDone: () => void) {
  const computed = getComputedStyle(element);
  const isMoving = element.getAnimations().length > 0;
  const properties = [
    "height",
    "paddingTop",
    "paddingBottom",
    "marginBottom",
    "flexGrow",
    "marginRight",
  ];
  const now = Object.fromEntries(
    properties.map((name) => [
      name,
      computed.getPropertyValue(name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)),
    ]),
  );
  const opacity = computed.opacity;

  for (const animation of element.getAnimations()) {
    animation.cancel();
  }

  const [closed, opened] = frames(element);
  let from = opened;
  let to = closed;

  if (toOpen) {
    from = closed;
    to = opened;
  }

  if (isMoving) {
    from = Object.fromEntries(Object.keys(from).map((name) => [name, now[name] ?? ""]));
  }

  const spatial = motion("--spatial-default");
  const effects = motion("--effects-default");
  element.animate(
    [
      { ...from, overflow: "clip" },
      { ...to, overflow: "clip" },
    ],
    {
      ...spatial,
      fill: toOpen ? "none" : "forwards",
    },
  ).onfinish = onDone;
  element.animate(
    [
      { opacity: isMoving ? opacity : String(Number(!toOpen)) },
      { opacity: String(Number(toOpen)) },
    ],
    {
      ...effects,
      fill: toOpen ? "none" : "forwards",
    },
  );
}

// One list on its own screen: the lists to pick from when there are more, its name and count, a
// segment per item, its rows and the field to add one fixed at the bottom. Rows that come, go or
// move slide, and their neighbours follow. The menu and its dialogs are a history entry, so Back
// closes them first. onGone: no list is left to show, and the screen closes
export function ListsScreen({
  state,
  onBack,
  onGone,
}: {
  state: ListsState;
  onBack: () => void;
  onGone: () => void;
}) {
  const ui = useStateValue(state.uiState);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  // the history entry of the menu or a dialog: being popped by the screen, and what waits for it
  const [entry] = useState<{ isPopping: boolean; after: TOption<() => void> }>(() => ({
    isPopping: false,
    after: undefined,
  }));
  const hasOverlay = isMenuOpen || ui.dialog !== undefined;
  const list = ui.list;
  useFitViewport(screen);

  useEffect(() => {
    if (!hasOverlay) {
      return;
    }

    history.pushState(history.state, "");
    let isHeld = true;
    const onPop = () => {
      isHeld = false;
      setMenuOpen(false);
      state.dismissDialog();
    };
    window.addEventListener("popstate", onPop, { once: true });

    return () => {
      window.removeEventListener("popstate", onPop);

      if (isHeld) {
        entry.isPopping = true;
        window.addEventListener(
          "popstate",
          () => {
            entry.isPopping = false;
            const after = entry.after;
            entry.after = undefined;
            after?.();
          },
          { once: true },
        );
        history.back();
      }
    };
  }, [hasOverlay]);

  // closing waits for the overlay's entry to leave the history first
  useEffect(() => {
    if (!ui.isGone) {
      return;
    }

    if (entry.isPopping) {
      entry.after = onGone;
    } else {
      onGone();
    }
  }, [ui.isGone]);

  const events: TListsEvents = {
    onSelect: (listId) => state.select(listId),
    onToggle: (item) => state.toggle(item),
    onStartEdit: (item) => state.startEdit(item),
    onEditChange: (text) => state.onEditChange(text),
    onCommitEdit: () => state.commitEdit(),
    onDelete: (item) => state.delete(item),
    onAddDraftChange: (text) => state.onAddDraftChange(text),
    onAdd: () => state.add(),
    onOpenRename: () => state.openRename(),
    onRenameChange: (text) => state.onRenameChange(text),
    onConfirmRename: () => state.confirmRename(),
    onOpenDelete: () => state.openDelete(),
    onConfirmDelete: () => state.confirmDelete(),
    onDismissDialog: () => state.dismissDialog(),
  };

  let content = null;

  if (list !== undefined) {
    content = (
      <>
        {ui.lists.length > 1 && (
          <div class="list-picker">
            <SegmentedChoice
              options={ui.lists.map((it) => it.id)}
              selected={list.id}
              label={(id) => ui.lists.find((it) => it.id === id)?.name ?? ""}
              onSelect={events.onSelect}
              name={strings.list_lists}
            />
          </div>
        )}
        <ListBody key={list.id} list={list} state={state} ui={ui} events={events} />
        <AddBar draft={ui.addDraft} onDraftChange={events.onAddDraftChange} onAdd={events.onAdd} />
      </>
    );
  }

  let actions = null;

  if (list !== undefined) {
    actions = (
      <IconButton icon="more_vert" label={strings.list_actions} onClick={() => setMenuOpen(true)} />
    );
  }

  return (
    <div ref={screen} class="screen fits-viewport">
      <InnerScreenHead onBack={onBack} actions={actions} />
      {content}
      {isMenuOpen && (
        <>
          <button
            class="list-menu-scrim"
            type="button"
            tabIndex={-1}
            aria-label={strings.action_close}
            onClick={() => setMenuOpen(false)}
          />
          <div class="list-menu" role="menu">
            <button
              class="list-menu-item"
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                events.onOpenRename();
              }}
            >
              {strings.list_rename}
            </button>
            <button
              class="list-menu-item"
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                events.onOpenDelete();
              }}
            >
              {strings.list_delete}
            </button>
          </div>
        </>
      )}
      <ListDialog ui={ui} events={events} />
    </div>
  );
}

// The list's top and its rows. A row that comes opens, one whose item goes closes where it was, and
// one that moves slides to its place; a new list fades in
function ListBody({
  list,
  state,
  ui,
  events,
}: {
  list: TTodoList;
  state: ListsState;
  ui: TListsUiState;
  events: TListsEvents;
}) {
  // the rows shown, kept between draws; each row's top at the last draw, so a row that moved
  // slides to its place; what each row's and segment's element is doing
  const [rows] = useState(() => ({ current: shownRows(list.items) }));
  const [reorder] = useState(
    () =>
      new ReorderState((key, index) => {
        const row = rows.current.find((it) => it.key === key);

        if (row !== undefined) {
          state.move(row.item.id, index);
        }
      }),
  );
  const dragging = useStateValue(reorder.state);
  const body = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [, setVersion] = useState(0);
  const [placed] = useState<{ tops: Map<string, number> }>(() => ({ tops: new Map() }));
  const [motions] = useState(() => new WeakMap<Element, "open" | "opening" | "closing">());
  rows.current = nextShownRows(rows.current, list.items);
  const shown = rows.current;
  const live = shown.filter((row) => !row.isLeaving);
  const update = (change: (rows: TShownRow[]) => TShownRow[]) => {
    rows.current = change(rows.current);
    setVersion((version) => version + 1);
  };

  useLayoutEffect(() => {
    body.current?.animate({ opacity: [0, 1] }, motion("--effects-default"));
  }, []);

  // each row and segment opens, closes or turns round as its row asks
  useLayoutEffect(() => {
    const root = body.current;

    if (root === null) {
      return;
    }

    for (const row of rows.current) {
      for (const element of root.querySelectorAll<HTMLElement>(
        `[data-key="${CSS.escape(row.key)}"]`,
      )) {
        const now = motions.get(element);

        if (row.isLeaving && now !== "closing") {
          motions.set(element, "closing");
          turn(element, false, () => update((it) => closed(it, row.key)));
        } else if (!row.isLeaving && (now === "closing" || (now === undefined && row.isNew))) {
          motions.set(element, "opening");
          turn(element, true, () => {
            motions.set(element, "open");
            update((it) => opened(it, row.key));

            // a row added here comes into view
            if (isUnsaved(row.item) && element.classList.contains("list-row-slot")) {
              element.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
          });
        } else if (now === undefined) {
          motions.set(element, "open");
        }
      }
    }
  });

  useLayoutEffect(() => {
    const element = container.current;

    if (element === null) {
      return;
    }

    const tops = new Map<string, number>();

    for (const slot of element.querySelectorAll<HTMLElement>(".list-row-slot")) {
      const key = slot.dataset.key ?? "";
      const top = slot.offsetTop;
      const before = placed.tops.get(key);
      tops.set(key, top);

      if (before !== undefined && before !== top && key !== dragging.draggedId) {
        slot.animate(
          [{ translate: `0 ${before - top}px` }, { translate: "0 0" }],
          motion("--spatial-default"),
        );
      }
    }

    placed.tops = tops;
  });

  let ordered = shown;

  if (dragging.draggedId !== undefined) {
    ordered = dragging.order.flatMap((key) => shown.filter((row) => row.key === key));
  }

  const orderedLive = ordered.filter((row) => !row.isLeaving);
  let classes = "list-body";

  if (isFinished(list)) {
    classes += " finished";
  }

  return (
    <div ref={body} class={`screen-content ${classes}`}>
      <ListHero list={list} rows={shown} error={ui.error} />
      <div ref={container} class="list-rows">
        {ordered.map((row) => {
          const isDragged = dragging.draggedId === row.key;
          let edit = ui.editing;

          if (edit?.itemId !== row.item.id) {
            edit = undefined;
          }

          let dragOffset = 0;

          if (isDragged) {
            dragOffset = dragging.offset;
          }

          return (
            <ItemRow
              key={row.key}
              row={row}
              isFirst={orderedLive[0] === row}
              isLast={orderedLive.at(-1) === row}
              edit={edit}
              isDragged={isDragged}
              dragOffset={dragOffset}
              events={events}
              onDragStart={() => {
                const heights = new Map<string, number>();

                for (const element of container.current?.querySelectorAll<HTMLElement>(
                  ".list-row-slot",
                ) ?? []) {
                  heights.set(element.dataset.key ?? "", element.offsetHeight + ROW_GAP);
                }

                reorder.start(
                  row.key,
                  live.map((it) => it.key),
                  heights,
                );
              }}
              onDrag={(dy) => reorder.drag(dy)}
              onDragEnd={() => reorder.end()}
            />
          );
        })}
      </div>
    </div>
  );
}

// The top of a list: its name with "Until…" under it and the big count, a segment per row that
// fills when its item is ticked, why the last change was not made, and, once finished, when the
// list disappears
function ListHero({
  list,
  rows,
  error,
}: {
  list: TTodoList;
  rows: TShownRow[];
  error: TListsUiState["error"];
}) {
  const count = useRef<HTMLSpanElement>(null);
  const segments = useRef<HTMLDivElement>(null);
  const [isBar, setBar] = useState(false);
  const total = list.items.length;
  const done = doneCount(list);
  const finished = isFinished(list);
  const end = disappearsAt(list);
  const live = rows.filter((row) => !row.isLeaving).length;
  // the last lines shown, so they stay while they fold away
  const [last] = useState<{ error: string; finish: string; done: number }>(() => ({
    error: "",
    finish: "",
    done,
  }));

  if (error !== undefined) {
    last.error = accountErrorText(error);
  }

  if (finished && end !== undefined) {
    last.finish = strings.list_done_disappears(formatEndTime(end));
  }

  useLayoutEffect(() => {
    if (done !== last.done) {
      last.done = done;
      count.current?.animate({ scale: [POP_FROM, 1] }, motion("--spatial-default"));
      count.current?.animate({ opacity: [0, 1] }, motion("--effects-default"));
    }
  }, [done]);

  useLayoutEffect(() => {
    const element = segments.current;

    if (element === null) {
      return;
    }

    const measure = () => {
      setBar(live * NARROWEST_SEGMENT + (live - 1) * SEGMENT_GAP > element.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, [live]);

  let segmentClasses = "list-segments";

  if (isBar) {
    segmentClasses += " bar";
  }

  let liveIndex = 0;

  return (
    <>
      <div class="list-hero">
        <div class="list-hero-name">
          <h1 class="emph">{list.name}</h1>
          {list.endsAt !== undefined && !finished && (
            <p class="body-medium muted">{strings.list_until(formatEndTime(list.endsAt))}</p>
          )}
        </div>
        <p class="list-count loud" role="img" aria-label={strings.list_progress(done, total)}>
          <span ref={count} class="list-count-done">
            {done}
          </span>
          <span class="list-count-total">/{total}</span>
        </p>
      </div>
      <div ref={segments} class={segmentClasses} aria-hidden="true">
        {rows.map((row) => {
          let classes = "list-segment";

          if (!row.isLeaving) {
            if (liveIndex < done) {
              classes += " on";
            }

            liveIndex += 1;
          }

          return <i key={row.key} class={classes} data-key={row.key} />;
        })}
      </div>
      <div class={`list-fold${error !== undefined ? " shown" : ""}`} aria-live="polite">
        <div>
          <p class="body-medium error-text list-error">{error !== undefined && last.error}</p>
        </div>
      </div>
      <div class={`list-fold${finished && end !== undefined ? " shown" : ""}`}>
        <div>
          <p class="list-finish">{last.finish}</p>
        </div>
      </div>
    </>
  );
}

// the open dialog of the menu: Rename with the list's name, or Delete's confirmation
function ListDialog({ ui, events }: { ui: TListsUiState; events: TListsEvents }) {
  if (ui.dialog === undefined) {
    return null;
  }

  let title = strings.list_rename;
  let body = (
    <OutlinedTextField
      label={strings.list_name}
      value={ui.renameDraft}
      onValueChange={events.onRenameChange}
    />
  );
  let confirm = (
    <TextButton
      text={strings.action_save}
      enabled={ui.renameDraft.trim() !== ""}
      onClick={events.onConfirmRename}
    />
  );

  if (ui.dialog === EListDialog.Delete) {
    title = strings.list_delete_title(ui.dialogList?.name ?? "");
    body = <p class="body-medium muted">{strings.list_delete_text}</p>;
    confirm = <TextButton text={strings.list_delete} onClick={events.onConfirmDelete} />;
  }

  return (
    <div class="dialog-scrim">
      <button
        class="sheet-dismiss"
        type="button"
        tabIndex={-1}
        aria-label={strings.action_close}
        onClick={events.onDismissDialog}
      />
      <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="list-dialog-title">
        <h2 class="headline-small" id="list-dialog-title">
          {title}
        </h2>
        {body}
        <div class="dialog-actions">
          <TextButton text={strings.action_cancel} onClick={events.onDismissDialog} />
          {confirm}
        </div>
      </section>
    </div>
  );
}
