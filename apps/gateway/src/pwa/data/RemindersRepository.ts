import type { TReminder } from "../model/Reminder";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import { SRemindersBody, type TRemindersBody } from "./remote/ReminderBodies";
import { derived, MutableState, type TState } from "./State";

type TRemindersState = { generation: number; reminders: TReminder[] };

// The account's due nagging reminders from the gateway, by first fire, held in memory for the
// current session. They are read again whenever refresh is called: the live stream's `check` and
// `reminders` events. Done and snooze show the reminders the server answers after them; a refused
// or failed one reads them again, since an update in chat replaces a reminder's id. Requests go one
// at a time
export class RemindersRepository {
  readonly #api: ApiClient;
  readonly #state = new MutableState<TRemindersState>({ generation: 0, reminders: [] });
  #requests: Promise<void> = Promise.resolve();

  readonly reminders: TState<TReminder[]>;

  constructor(api: ApiClient, sessionStore: SessionStore) {
    this.#api = api;
    this.reminders = derived([this.#state], () => this.#state.value.reminders);
    sessionStore.session.subscribe(() => {
      this.#state.update((current) => ({ generation: current.generation + 1, reminders: [] }));
    });
  }

  // reads the reminders again
  refresh() {
    this.#requests = this.#requests.then(() => this.#read());
  }

  // stops the reminder id: its repeats end and its done receipt goes into its chat
  done(id: number) {
    this.#act(id, "done");
  }

  // hides the reminder id's card until its next fire
  snooze(id: number) {
    this.#act(id, "snooze");
  }

  #act(id: number, action: "done" | "snooze") {
    const generation = this.#state.value.generation;
    this.#requests = this.#requests.then(async () => {
      const result = await this.#api.postSignedIn(
        `/api/reminders/${id}/${action}`,
        {},
        SRemindersBody,
      );

      if (result.kind !== "success") {
        await this.#read();
        return;
      }

      this.#set(generation, result.value);
    });
  }

  async #read() {
    const generation = this.#state.value.generation;
    const result = await this.#api.getSignedIn("/api/reminders", SRemindersBody);

    if (result.kind === "success") {
      this.#set(generation, result.value);
    }
  }

  #set(generation: number, body: TRemindersBody) {
    if (this.#state.value.generation !== generation) {
      return;
    }

    this.#state.update((current) => ({
      ...current,
      reminders: body.reminders.map((reminder) => ({
        id: reminder.id,
        conversationKey: reminder.conversationKey,
        title: reminder.title,
        nextRunAt: reminder.nextRunAt,
        firstFiredAt: reminder.firstFiredAt,
        isSnoozed: reminder.snoozed,
      })),
    }));
  }
}
