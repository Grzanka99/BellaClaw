/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { doneCount, type TTodoList } from "../../model/TodoList";
import { strings } from "../../strings";
import { accountErrorText } from "../components/AccountErrors";
import { IconButton, TextButton } from "../components/Buttons";
import { OutlinedTextField } from "../components/OutlinedTextField";
import { formatEndTime } from "../components/TimeFormat";
import { BackTopBar } from "../components/TopBar";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { AddRow, ItemRow, type TListsEvents } from "./ListRows";
import { EListDialog, type ListsState, type TListsUiState } from "./ListsState";
import { ReorderState } from "./Reorder";

// a row moving to its new place, as Compose's animateItem
const PLACEMENT_MS = 250;

// One list on its own screen: its progress, a chip per list when there are more, its items and a
// row to add one. It fits the visual viewport, so the keyboard leaves the top bar in place. The menu
// and its dialogs are a history entry, so Back closes them first. onGone:
// no list is left to show, and the screen closes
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
  const [reorder] = useState(() => new ReorderState((itemId, index) => state.move(itemId, index)));
  const dragging = useStateValue(reorder.state);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  // each row's top at the last draw, by item id, so a row that moved slides to its place
  const [placed] = useState<{ tops: Map<string, number> }>(() => ({ tops: new Map() }));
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

  useLayoutEffect(() => {
    const container = rows.current;

    if (container === null) {
      return;
    }

    const tops = new Map<string, number>();

    for (const element of container.querySelectorAll<HTMLElement>("[data-item-id]")) {
      const itemId = element.dataset.itemId ?? "";
      const top = element.offsetTop;
      const before = placed.tops.get(itemId);
      tops.set(itemId, top);

      if (before !== undefined && before !== top && itemId !== dragging.draggedId) {
        element.animate([{ translate: `0 ${before - top}px` }, { translate: "0 0" }], {
          duration: PLACEMENT_MS,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
        });
      }
    }

    placed.tops = tops;
  });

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
    let items = list.items;

    if (dragging.draggedId !== undefined) {
      items = dragging.order;
    }

    content = (
      <div class="screen-content lists">
        <ListHeader list={list} ui={ui} onSelect={events.onSelect} />
        <div ref={rows} class="list-rows">
          {items.map((item) => {
            const isDragged = dragging.draggedId === item.id;
            let edit = ui.editing;

            if (edit?.itemId !== item.id) {
              edit = undefined;
            }

            let dragOffset = 0;

            if (isDragged) {
              dragOffset = dragging.offset;
            }

            return (
              <ItemRow
                key={item.id}
                item={item}
                edit={edit}
                isDragged={isDragged}
                dragOffset={dragOffset}
                events={events}
                onDragStart={() => {
                  const heights = new Map<string, number>();

                  for (const element of rows.current?.querySelectorAll<HTMLElement>(
                    "[data-item-id]",
                  ) ?? []) {
                    heights.set(element.dataset.itemId ?? "", element.offsetHeight);
                  }

                  reorder.start(item.id, list.items, heights);
                }}
                onDrag={(dy) => reorder.drag(dy)}
                onDragEnd={() => reorder.end()}
              />
            );
          })}
        </div>
        <AddRow draft={ui.addDraft} onDraftChange={events.onAddDraftChange} onAdd={events.onAdd} />
      </div>
    );
  }

  let actions = null;

  if (list !== undefined) {
    actions = (
      <IconButton icon="more_vert" label={strings.list_actions} onClick={() => setMenuOpen(true)} />
    );
  }

  return (
    <div ref={screen} class="screen lists-screen fits-viewport">
      <BackTopBar title={list?.name ?? ""} onBack={onBack} actions={actions} />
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

// "3 of 7 · until today 20:00", the progress bar, why the last change was not made, and a chip per
// list when there is more than one
function ListHeader({
  list,
  ui,
  onSelect,
}: {
  list: TTodoList;
  ui: TListsUiState;
  onSelect: (listId: string) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const total = list.items.length;
  const done = doneCount(list);
  let progress = 0;

  if (total > 0) {
    progress = done / total;
  }

  // a custom property set through the CSSOM, which the CSP allows
  useLayoutEffect(() => {
    bar.current?.style.setProperty("--progress", String(progress));
  }, [progress]);

  let summary = strings.list_progress(done, total);

  if (list.endsAt !== undefined) {
    summary = strings.list_progress_until(done, total, formatEndTime(list.endsAt));
  }

  let barClasses = "list-progress";

  if (progress === 0) {
    barClasses += " empty";
  } else if (progress === 1) {
    barClasses += " full";
  }

  return (
    <div class="list-header">
      <p class="body-medium muted">{summary}</p>
      <div
        ref={bar}
        class={barClasses}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <span class="list-progress-active" />
        <span class="list-progress-track" />
      </div>
      {ui.error !== undefined && (
        <p class="body-medium error-text list-error">{accountErrorText(ui.error)}</p>
      )}
      {ui.lists.length > 1 && (
        <div class="list-chips">
          {ui.lists.map((other) => {
            let classes = "list-chip";

            if (other.id === list.id) {
              classes += " selected";
            }

            return (
              <button
                key={other.id}
                class={classes}
                type="button"
                aria-pressed={String(other.id === list.id)}
                onClick={() => onSelect(other.id)}
              >
                {strings.list_chip(other.name, doneCount(other), other.items.length)}
              </button>
            );
          })}
        </div>
      )}
    </div>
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
