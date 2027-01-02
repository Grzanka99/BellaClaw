/** @jsxImportSource hono/jsx/dom */
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TReminder } from "../../model/Reminder";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { formatTime } from "../components/TimeFormat";
import { Fold } from "./Fold";
import { useLeavingItems } from "./LeavingItems";

type TRowLook = { isLead: boolean; others: number };

// The chat's due reminders, in rose, atop the live block: the first one's row, and while isOpen a
// row for each of the others under it, 3 px apart. With more than one, "+N" on the first row shows
// or folds the others with onToggle. Each row snoozes its reminder with onSnooze and marks it done
// with onDone. A row that comes or goes opens or closes with its content in view. isLast: nothing
// follows, so the bottom corners round
export function ReminderStack({
  reminders,
  isOpen,
  isLast,
  onToggle,
  onSnooze,
  onDone,
}: {
  reminders: TReminder[];
  isOpen: boolean;
  isLast: boolean;
  onToggle: () => void;
  onSnooze: (id: number) => void;
  onDone: (id: number) => void;
}) {
  const items = useLeavingItems(reminders, (reminder) => reminder.id);
  const lead = items.find((item) => item.phase !== "leaving")?.key;
  // what each row last showed while present, so a leaving row closes as it was
  const [looks] = useState(() => new Map<number | string, TRowLook>());
  let classes = "reminder-stack";

  if (isLast) {
    classes += " last";
  }

  // no gap above the first row showing
  let shownBefore = false;

  return (
    <div class={classes}>
      {items.map((item) => {
        let look = looks.get(item.key) ?? { isLead: false, others: 0 };

        if (item.phase !== "leaving") {
          const leads = item.key === lead;
          let others = 0;

          if (leads) {
            others = reminders.length - 1;
          }

          look = { isLead: leads, others };
          looks.set(item.key, look);
        }

        const isLead = look.isLead;
        let rowClasses = "reminder-fold";

        if (shownBefore) {
          rowClasses += " gap";
        }

        if (item.key === lead || (isOpen && item.phase !== "leaving")) {
          shownBefore = true;
        }

        return (
          <Fold
            key={item.key}
            open={item.phase === "shown" && (item.key === lead || isOpen)}
            bottom="0px"
            classes={rowClasses}
          >
            <ReminderRow
              reminder={item.value}
              others={look.others}
              isOpen={isOpen}
              isLead={isLead}
              onToggle={onToggle}
              onSnooze={() => onSnooze(item.value.id)}
              onDone={() => onDone(item.value.id)}
            />
          </Fold>
        );
      })}
    </div>
  );
}

// One reminder: its title, "+N" when it leads others, Snooze and the tick in one row; a title too
// long for that row takes its own line above them
function ReminderRow({
  reminder,
  others,
  isOpen,
  isLead,
  onToggle,
  onSnooze,
  onDone,
}: {
  reminder: TReminder;
  others: number;
  isOpen: boolean;
  isLead: boolean;
  onToggle: () => void;
  onSnooze: () => void;
  onDone: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLSpanElement>(null);
  const end = useRef<HTMLDivElement>(null);

  // the row turns long when the end wraps under the title
  useLayoutEffect(() => {
    const element = row.current;
    const text = title.current;
    const tail = end.current;

    if (element === null || text === null || tail === null) {
      return;
    }

    const resizes = new ResizeObserver(() => {
      element.classList.toggle("long", tail.offsetTop >= text.offsetTop + text.offsetHeight);
    });
    resizes.observe(element);

    return () => {
      resizes.disconnect();
    };
  }, []);

  let classes = "reminder-row";

  if (isLead) {
    classes += " lead";
  }

  let toggleLabel = strings.reminders_show;

  if (isOpen) {
    toggleLabel = strings.reminders_collapse;
  }

  return (
    <div ref={row} class={classes}>
      <span ref={title} class="reminder-title emph">
        {reminder.title}
      </span>
      <div ref={end} class="reminder-end">
        {others > 0 && (
          <button
            class="reminder-toggle"
            type="button"
            aria-expanded={String(isOpen)}
            aria-label={toggleLabel}
            onClick={onToggle}
          >
            <span>{strings.reminders_more(others)}</span>
            <Icon name="expand_more" />
          </button>
        )}
        <button class="reminder-snooze emph" type="button" onClick={onSnooze}>
          {strings.reminder_snooze}
        </button>
        <TickButton title={reminder.title} onDone={onDone} />
      </div>
    </div>
  );
}

// the 48 px tick that marks the reminder title done; its label names the reminder. It rounds while
// pressed
function TickButton({ title, onDone }: { title: string; onDone: () => void }) {
  return (
    <button
      class="reminder-tick"
      type="button"
      aria-label={strings.reminder_mark_done(title)}
      onClick={onDone}
    >
      <Icon name="check" />
    </button>
  );
}

// A snoozed reminder at the end of the chat: its title, when it comes again, and its tick
export function SnoozedReminderRow({
  reminder,
  onDone,
}: {
  reminder: TReminder;
  onDone: (id: number) => void;
}) {
  return (
    <div class="snoozed-reminder">
      <span class="snoozed-reminder-title emph">{reminder.title}</span>
      <div class="snoozed-reminder-end">
        <span class="snoozed-reminder-next">
          {strings.reminder_next(formatTime(reminder.nextRunAt))}
        </span>
        <TickButton title={reminder.title} onDone={() => onDone(reminder.id)} />
      </div>
    </div>
  );
}
