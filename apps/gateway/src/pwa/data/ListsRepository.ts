import type { TListOperation, TOption } from "@bellaclaw/shared";
import type { TAccountError } from "../model/Account";
import { disappearsAt, type TListChange, type TTodoList } from "../model/TodoList";
import { failureOf } from "./AccountRepository";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import { SListsBody, type TListsBody } from "./remote/ListBodies";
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

// A change shown before the server answers it; at is the list's last change meanwhile
type TPending = { id: number; change: TListChange; at: number };

// server: the lists last read, undefined before the first read; pending: changes not answered
// yet, in order
type TListsState = {
  generation: number;
  server: TOption<TTodoList[]>;
  pending: TPending[];
  error: TOption<TAccountError>;
};

// The account's to-do lists from the gateway, held in memory for the current session. They are
// read again whenever refresh is called: the live stream's `check` and `lists` events. A change
// from the app shows at once on top of the lists read, and is sent one request at a time (reads
// too), so changes reach the server in order and an older answer never lands after a newer one. A
// refused or failed change is dropped, sets error, and the lists are read again. An item added
// here has a temporary id until the server answers; a change queued on it meanwhile is sent with
// the id the server gave it. A finished list
// swiped away is hidden until its next change, for as long as the page lives. now ticks the time
// the lists are shown at, so ended lists leave on time.
export class ListsRepository {
  readonly #api: ApiClient;
  readonly #state = new MutableState<TListsState>({
    generation: 0,
    server: undefined,
    pending: [],
    error: undefined,
  });
  // the finished lists swiped away, by list id, each with the list's last change then
  readonly #dismissed = new MutableState<ReadonlyMap<string, number>>(new Map());
  #requests: Promise<void> = Promise.resolve();
  #nextPendingId = 0;

  // The lists to show, undefined before the first read: not ended, not swiped away, and a finished
  // list without an end for an hour after its last change. By end, the nearest first, then the
  // oldest first; a finished list keeps its place
  readonly lists: TState<TOption<TTodoList[]>>;

  // why the last change was not made, until the next change
  readonly error: TState<TOption<TAccountError>>;

  constructor(api: ApiClient, sessionStore: SessionStore, now: TState<number>) {
    this.#api = api;
    sessionStore.session.subscribe(() => {
      this.#state.update((current) => ({
        generation: current.generation + 1,
        server: undefined,
        pending: [],
        error: undefined,
      }));
    });
    this.lists = derived([this.#state, this.#dismissed, now], () => {
      const { server, pending } = this.#state.value;

      if (server === undefined) {
        return undefined;
      }

      return pending
        .reduce(applying, server)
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
    this.error = derived([this.#state], () => this.#state.value.error);
  }

  // reads the lists again
  refresh() {
    this.#requests = this.#requests.then(() => this.#read());
  }

  // shows change at once and sends it; settles once the server answered and, on a refusal, the
  // lists were read again
  change(change: TListChange): Promise<void> {
    this.#nextPendingId += 1;
    const pending: TPending = { id: this.#nextPendingId, change, at: Date.now() };
    const generation = this.#state.value.generation;
    this.#state.update((current) => ({
      ...current,
      pending: [...current.pending, pending],
      error: undefined,
    }));
    this.#requests = this.#requests.then(async () => {
      // the change as queued now: an item added since has its server id
      const queued = this.#state.value.pending.find((it) => it.id === pending.id)?.change ?? change;
      const result = await this.#api.postSignedIn(
        "/api/lists/changes",
        { operations: [operationOf(queued)] },
        SListsBody,
      );
      const current = this.#state.value;

      if (current.generation !== generation) {
        return;
      }

      let rest = current.pending.filter((it) => it.id !== pending.id);

      if (result.kind === "success") {
        const server = toLists(result.value);

        // the server appends an added item, so the list's last item is it
        if (queued.kind === "addItem") {
          const added = server.find((list) => list.id === queued.listId)?.items.at(-1);
          const temporaryId = `pending-${pending.id}`;

          if (added !== undefined) {
            rest = rest.map((it) => {
              if ("itemId" in it.change && it.change.itemId === temporaryId) {
                return { ...it, change: { ...it.change, itemId: added.id } };
              }

              return it;
            });
          }
        }

        this.#state.value = { ...current, server, pending: rest };
        return;
      }

      this.#state.value = { ...current, pending: rest, error: failureOf(result) };
      await this.#read();
    });

    return this.#requests;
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

    this.#state.update((current) => ({ ...current, server: toLists(result.value) }));
  }
}

function toLists(body: TListsBody): TTodoList[] {
  return body.lists.map((list) => ({
    id: list.id,
    name: list.name,
    endsAt: list.expiresAt ?? undefined,
    updatedAt: list.updatedAt,
    items: list.items.map((item) => ({ id: item.id, text: item.text, done: item.done })),
  }));
}

function operationOf(change: TListChange): TListOperation {
  if (change.kind === "setDone") {
    return { op: "update_item", itemId: change.itemId, done: change.done };
  }

  if (change.kind === "editItem") {
    return { op: "update_item", itemId: change.itemId, text: change.text };
  }

  if (change.kind === "addItem") {
    return { op: "add_items", listId: change.listId, items: [change.text] };
  }

  if (change.kind === "moveItem") {
    return { op: "move_item", itemId: change.itemId, toIndex: change.toIndex };
  }

  if (change.kind === "deleteItem") {
    return { op: "delete_item", itemId: change.itemId };
  }

  if (change.kind === "renameList") {
    return { op: "rename_list", listId: change.listId, name: change.name };
  }

  return { op: "delete_list", listId: change.listId };
}

// these lists with pending made, the changed list's last change at the pending's time
function applying(lists: TTodoList[], pending: TPending): TTodoList[] {
  const change = pending.change;

  if (change.kind === "deleteList") {
    return lists.filter((list) => list.id !== change.listId);
  }

  return lists.map((list) => {
    const items = list.items;
    let changed = list;

    if (change.kind === "setDone" && items.some((item) => item.id === change.itemId)) {
      changed = {
        ...list,
        items: items.map((item) => {
          if (item.id === change.itemId) {
            return { ...item, done: change.done };
          }

          return item;
        }),
      };
    } else if (change.kind === "editItem" && items.some((item) => item.id === change.itemId)) {
      changed = {
        ...list,
        items: items.map((item) => {
          if (item.id === change.itemId) {
            return { ...item, text: change.text };
          }

          return item;
        }),
      };
    } else if (change.kind === "deleteItem" && items.some((item) => item.id === change.itemId)) {
      changed = { ...list, items: items.filter((item) => item.id !== change.itemId) };
    } else if (change.kind === "moveItem") {
      const item = items.find((it) => it.id === change.itemId);

      if (item !== undefined) {
        const rest = items.filter((it) => it !== item);
        const index = Math.min(Math.max(change.toIndex, 0), rest.length);
        changed = { ...list, items: [...rest.slice(0, index), item, ...rest.slice(index)] };
      }
    } else if (change.kind === "addItem" && list.id === change.listId) {
      changed = {
        ...list,
        items: [...items, { id: `pending-${pending.id}`, text: change.text, done: false }],
      };
    } else if (change.kind === "renameList" && list.id === change.listId) {
      changed = { ...list, name: change.name };
    }

    if (changed === list) {
      return list;
    }

    return { ...changed, updatedAt: pending.at };
  });
}
