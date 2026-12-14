/** @jsxImportSource hono/jsx/dom */
import type { TReminder } from "../../model/Reminder";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { formatTime } from "../components/TimeFormat";

// The chat's due reminders pinned under the pills: the first one's card, and while isOpen a card
// for each of the others below it. With more than one, "+N" on the first card shows or folds the
// others with onToggle. Each card snoozes its reminder with onSnooze and marks it done with onDone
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
  if (reminders.length === 0) {
    return null;
  }

  return (
    <div class="reminder-stack">
      {reminders.map((reminder, index) => {
        const isShown = index === 0 || isOpen;
        let classes = "reminder-slot";

        if (!isShown) {
          classes += " folded";
        }

        let lead = <Icon name="alarm" />;

        if (index === 0 && reminders.length > 1) {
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
              <span>{strings.reminders_more(reminders.length - 1)}</span>
              <Icon name="expand_more" />
            </button>
          );
        }

        return (
          <div key={reminder.id} class={classes} inert={!isShown}>
            <div>
              <div class="reminder-card">
                <div class="reminder-head">
                  {lead}
                  <span>{reminder.title}</span>
                </div>
                <div class="reminder-actions">
                  <button
                    class="reminder-snooze"
                    type="button"
                    onClick={() => onSnooze(reminder.id)}
                  >
                    {strings.reminder_snooze}
                  </button>
                  <FinishButton title={reminder.title} onDone={() => onDone(reminder.id)} />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// the 48 round checkmark that marks the reminder title done; its label names the reminder
function FinishButton({ title, onDone }: { title: string; onDone: () => void }) {
  return (
    <button
      class="reminder-finish"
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
