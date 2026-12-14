/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import type { TReminder } from "../../model/Reminder";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { formatTime } from "../components/TimeFormat";

// The chat's due reminders pinned under the pills: the first one's card, and while isOpen a card
// for each of the others below it. With more than one, "+N" on the first card shows or folds the
// others with onToggle. Each card snoozes its reminder with onSnooze and marks it done with onDone.
// The first card stays put; the others end above the composer and scroll within
export function ReminderStack({
  reminders,
  isOpen,
  onToggle,
  onSnooze,
  onDone,
}: {
  reminders: TReminder[];
  isOpen: boolean;
  onToggle: () => void;
  onSnooze: (id: number) => void;
  onDone: (id: number) => void;
}) {
  const [first, ...others] = reminders;

  if (first === undefined) {
    return null;
  }

  let lead = <Icon name="alarm" />;

  if (others.length > 0) {
    let label = strings.reminders_show;

    if (isOpen) {
      label = strings.reminders_collapse;
    }

    lead = (
      <button
        class="reminder-toggle"
        type="button"
        aria-expanded={String(isOpen)}
        aria-label={label}
        onClick={onToggle}
      >
        <span>{strings.reminders_more(others.length)}</span>
        <Icon name="expand_more" />
      </button>
    );
  }

  let classes = "reminder-slot";

  if (!isOpen) {
    classes += " folded";
  }

  return (
    <div class="reminder-stack">
      <ReminderCard reminder={first} lead={lead} onSnooze={onSnooze} onDone={onDone} />
      <div class="reminder-more">
        {others.map((reminder) => (
          <div key={reminder.id} class={classes} inert={!isOpen}>
            <div>
              <ReminderCard
                reminder={reminder}
                lead={<Icon name="alarm" />}
                onSnooze={onSnooze}
                onDone={onDone}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// One reminder's card: lead and its title, Snooze and the checkmark
function ReminderCard({
  reminder,
  lead,
  onSnooze,
  onDone,
}: {
  reminder: TReminder;
  lead: Child;
  onSnooze: (id: number) => void;
  onDone: (id: number) => void;
}) {
  return (
    <div class="reminder-card">
      <div class="reminder-head">
        {lead}
        <span>{reminder.title}</span>
      </div>
      <div class="reminder-actions">
        <button class="reminder-snooze" type="button" onClick={() => onSnooze(reminder.id)}>
          {strings.reminder_snooze}
        </button>
        <FinishButton title={reminder.title} onDone={() => onDone(reminder.id)} />
      </div>
    </div>
  );
}

// the 48 round checkmark that marks the reminder title done; its label names the reminder
function FinishButton({ title, onDone }: { title: string; onDone: () => void }) {
  return (
    <button
      class="icon-button reminder-finish"
      type="button"
      aria-label={strings.reminder_mark_done(title)}
      onClick={onDone}
    >
      <Icon name="check" />
    </button>
  );
}

// A snoozed reminder at the end of the chat: its title, when it comes again, and its checkmark
export function SnoozedReminderRow({
  reminder,
  onDone,
}: {
  reminder: TReminder;
  onDone: (id: number) => void;
}) {
  return (
    <div class="snoozed-reminder">
      <span class="snoozed-reminder-title">{reminder.title}</span>
      <div class="reminder-actions">
        <span class="snoozed-reminder-next">
          {strings.reminder_next(formatTime(reminder.nextRunAt))}
        </span>
        <FinishButton title={reminder.title} onDone={() => onDone(reminder.id)} />
      </div>
    </div>
  );
}
