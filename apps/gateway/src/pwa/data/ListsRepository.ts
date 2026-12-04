import type { TOption } from "@bellaclaw/shared";
import { disappearsAt, type TTodoList } from "../model/TodoList";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import { SListsBody } from "./remote/ListBodies";
import { derived, MutableState, type TState } from "./State";

const MINUTE_MS = 60_000;

// The time now (epoch ms), then at the start of every minute
export function minuteTicks(): TState<number> {
  const now = new MutableState(Date.now());
  const tick = () => {
    now.value = Date.now();
    setTimeout(tick, MINUTE_MS - (now.value % MINUTE_MS));
  };
  setTimeout(tick, MINUTE_MS - (now.value % MINUTE_MS));

  return now;
}

// The account's to-do lists from the gateway, held in memory for the current session, for
// BellaClaw's pill. They are read again whenever refresh is called: the live stream's `check` and
// `lists` events; one read at a time, so an older answer never lands after a newer one. A finished
// list swiped away is hidden until its next change, for as long as the page lives. now ticks the
// time the lists are shown at, so ended lists leave on time.
export class ListsRepository {
  readonly #api: ApiClient;
  readonly #state = new MutableState<{ generation: number; server: TOption<TTodoList[]> }>({
    generation: 0,
    server: undefined,
  });
  // the finished lists swiped away, by list id, each with the list's last change then
  readonly #dismissed = new MutableState<ReadonlyMap<string, number>>(new Map());
  #reading: Promise<void> = Promise.resolve();

  // The lists to show, undefined before the first read: not ended, not swiped away, and a finished
  // list without an end for an hour after its last change. By end, the nearest first, then the
  // oldest first; a finished list keeps its place
  readonly lists: TState<TOption<TTodoList[]>>;

  constructor(api: ApiClient, sessionStore: SessionStore, now: TState<number>) {
    this.#api = api;
    sessionStore.session.subscribe(() => {
      this.#state.update((current) => ({ generation: current.generation + 1, server: undefined }));
    });
    this.lists = derived([this.#state, this.#dismissed, now], () => {
      const server = this.#state.value.server;

      if (server === undefined) {
        return undefined;
      }

      return server
        .filter((list) => {
          const end = disappearsAt(list);
          const dismissedAt = this.#dismissed.value.get(list.id);

          return (
            (end === undefined || end > now.value) &&
            (dismissedAt === undefined || dismissedAt < list.updatedAt)
          );
        })
        .sort((left, right) => (left.endsAt ?? Infinity) - (right.endsAt ?? Infinity));
    });
  }

  // reads the lists again
  refresh() {
    this.#reading = this.#reading.then(() => this.#read());
  }

  // hides the finished list until it changes again
  dismiss(list: TTodoList) {
    this.#dismissed.update((dismissed) => {
      const next = new Map(dismissed);
      next.set(list.id, list.updatedAt);

      return next;
    });
  }

  async #read() {
    const generation = this.#state.value.generation;
    const result = await this.#api.getSignedIn("/api/lists", SListsBody);

    if (result.kind !== "success" || this.#state.value.generation !== generation) {
      return;
    }

    this.#state.value = {
      generation,
      server: result.value.lists.map((list) => ({
        id: list.id,
        name: list.name,
        endsAt: list.expiresAt ?? undefined,
        updatedAt: list.updatedAt,
        items: list.items.map((item) => ({ id: item.id, text: item.text, done: item.done })),
      })),
    };
  }
}
