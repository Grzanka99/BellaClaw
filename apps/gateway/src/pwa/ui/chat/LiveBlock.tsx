/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TReminder } from "../../model/Reminder";
import { isFinished, type TTodoList } from "../../model/TodoList";
import { Fold } from "./Fold";
import { type TLeavingItem, useLeavingItems } from "./LeavingItems";
import { ListTile } from "./ListTile";
import { ReminderStack } from "./ReminderCard";
import { ResearchDetails } from "./ResearchDetails";
import { ResearchTile, useElapsedSeconds } from "./ResearchTile";
import type { TResearchTileState } from "./ResearchTileState";

// chat.css's corners of the live block
const OUTER = "var(--outer)";
const INNER = "var(--inner)";

type TRunning = Extract<TResearchTileState, { kind: "running" }>;

export type TLiveBlockEvents = {
  onOpenList: (listId: string) => void;
  onDismissList: (list: TTodoList) => void;
  onToggleReminders: () => void;
  onSnoozeReminder: (id: number) => void;
  onReminderDone: (id: number) => void;
  onToggleResearch: () => void;
  onCancelResearch: () => void;
  onDismissResearch: (runId: string) => void;
  onOpenAnswer: (messageId: string) => void;
};

// What runs in the chat, under its bar, as one connected group with 3 px gaps: the due reminders
// across the full width; under them the first of lists and the research side by side; and the
// research details opening under those while isResearchOpen. A missing part gives its room to the
// others, and the outer corners follow. A part that comes or goes changes size with its gap, and
// one that goes keeps its content while it closes
export function LiveBlock({
  lists,
  reminders,
  isRemindersOpen,
  research,
  isResearchOpen,
  events,
}: {
  lists: TTodoList[];
  reminders: TReminder[];
  isRemindersOpen: boolean;
  research: TOption<TResearchTileState>;
  isResearchOpen: boolean;
  events: TLiveBlockEvents;
}) {
  const list = lists[0];
  let running: TOption<TRunning>;

  if (research?.kind === "running") {
    running = research;
  }

  const hasReminders = reminders.length > 0;
  const hasTiles = list !== undefined || research !== undefined;
  const hasDetails = running !== undefined && isResearchOpen;
  const reminderPart = first(useLeavingItems(partOf(hasReminders, reminders), () => "reminders"));
  const tilesPart = first(useLeavingItems(partOf(hasTiles, true), () => "tiles"));
  const listPart = first(useLeavingItems(partOf(list !== undefined, list), () => "list"));
  const researchPart = first(
    useLeavingItems(partOf(research !== undefined, research), () => "research"),
  );
  const detailsPart = first(useLeavingItems(partOf(hasDetails, running), () => "details"));
  // the last run shown running, for the research tile's running face while it fades away; its
  // clock stops with it
  const [held] = useState<{ running: TOption<TRunning> }>(() => ({ running: undefined }));

  if (running !== undefined) {
    held.running = running;
  }

  const elapsed = useElapsedSeconds(held.running?.startedAt, running !== undefined);

  const open = pick(hasDetails, INNER, OUTER);
  const top = pick(hasReminders, INNER, OUTER);
  const listCorners = corners(
    top,
    pick(research !== undefined, INNER, top),
    pick(research !== undefined, INNER, open),
    open,
  );
  const researchCorners = corners(
    pick(list !== undefined, INNER, top),
    top,
    open,
    pick(list !== undefined, INNER, open),
  );
  // while the row itself opens or closes, its tiles keep their shares
  const isRowSteady = tilesPart?.phase === "shown";

  let listTile: Child = null;
  const heldList = listPart?.value;

  if (heldList !== undefined) {
    listTile = (
      <ListTile
        key={`${heldList.id}-${isFinished(heldList)}`}
        list={heldList}
        others={Math.max(0, lists.length - 1)}
        onOpen={() => events.onOpenList(heldList.id)}
        onDismiss={() => events.onDismissList(heldList)}
      />
    );
  }

  let researchTile: Child = null;
  const heldResearch = researchPart?.value;

  if (heldResearch !== undefined) {
    researchTile = (
      <ResearchTile
        pill={heldResearch}
        running={held.running}
        isOpen={isResearchOpen}
        elapsedSeconds={elapsed}
        onToggle={events.onToggleResearch}
        onDismiss={events.onDismissResearch}
        onOpenAnswer={events.onOpenAnswer}
      />
    );
  }

  const heldRunning = detailsPart?.value;

  return (
    <div class="live-block">
      {reminderPart !== undefined && (
        <Fold
          key="reminders"
          open={reminderPart.phase === "shown"}
          bottom={pick(hasTiles, INNER, OUTER)}
          classes={pick(hasTiles, "live-fold gap-below", "live-fold")}
        >
          <ReminderStack
            reminders={reminderPart.value}
            isOpen={isRemindersOpen}
            isLast={!hasTiles}
            onToggle={events.onToggleReminders}
            onSnooze={events.onSnoozeReminder}
            onDone={events.onReminderDone}
          />
        </Fold>
      )}
      {tilesPart !== undefined && (
        <Fold key="tiles" open={tilesPart.phase === "shown"} bottom={open} classes="live-fold">
          <div
            class={pick(
              listPart !== undefined && researchPart !== undefined,
              "live-tiles pair",
              "live-tiles",
            )}
          >
            <TileSlot classes={slotClasses(listPart, isRowSteady)} corners={listCorners}>
              {listTile}
            </TileSlot>
            <TileSlot classes={slotClasses(researchPart, isRowSteady)} corners={researchCorners}>
              {researchTile}
            </TileSlot>
          </div>
        </Fold>
      )}
      {detailsPart !== undefined && heldRunning !== undefined && (
        <Fold
          key="details"
          open={detailsPart.phase === "shown"}
          bottom={OUTER}
          classes="live-fold gap-above"
        >
          <ResearchDetails
            pill={heldRunning}
            isOpen={hasDetails}
            onCancel={events.onCancelResearch}
          />
        </Fold>
      )}
    </div>
  );
}

// a part as the one item of a list while it is there
function partOf<T>(isThere: boolean, value: TOption<T>): T[] {
  if (!isThere || value === undefined) {
    return [];
  }

  return [value];
}

function first<T>(items: TLeavingItem<T>[]): TOption<TLeavingItem<T>> {
  return items[0];
}

function pick(condition: boolean, yes: string, no: string): string {
  if (condition) {
    return yes;
  }

  return no;
}

function corners(topLeft: string, topRight: string, bottomRight: string, bottomLeft: string) {
  return [topLeft, topRight, bottomRight, bottomLeft];
}

const CORNER_PROPERTIES = ["--tl", "--tr", "--br", "--bl"];

// a tile's slot; its tile takes the corners from it, which follow with the default spring. Set on
// the element: the page allows no inline styles
function TileSlot({
  classes,
  corners,
  children,
}: {
  classes: string;
  corners: string[];
  children: Child;
}) {
  const slot = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    corners.forEach((corner, index) => {
      slot.current?.style.setProperty(CORNER_PROPERTIES[index] ?? "", corner);
    });
  }, [corners.join(" ")]);

  return (
    <div ref={slot} class={classes}>
      {children}
    </div>
  );
}

// a tile's slot: gone while its tile is away, coming or going, unless the whole row is
function slotClasses<T>(part: TOption<TLeavingItem<T>>, isRowSteady: boolean): string {
  let classes = "live-slot";

  if (part === undefined || (isRowSteady && part.phase !== "shown")) {
    classes += " gone";
  }

  return classes;
}
