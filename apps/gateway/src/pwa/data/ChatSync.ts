import type { TOption } from "@bellaclaw/shared";
import { isNewChatId } from "../model/Chat";
import {
  conversationOf,
  keyOf,
  PLAIN,
  type TChatState,
  type THistory,
  withEntry,
} from "./ChatState";
import type { ApiClient } from "./remote/ApiClient";
import {
  SCommandsBody,
  SConversationCreatedBody,
  SConversationsBody,
  SHistoryBody,
  SMentionsBody,
  type TConversationBody,
  type THistoryRowBody,
} from "./remote/ChatBodies";
import { MutableState } from "./State";

// the list's entry in failed; conversation keys always hold a colon
const LIST = "list";

// Runs tasks one at a time, in the order they were given
export class Lock {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(task);
    this.#tail = result.catch(() => undefined);

    return result;
  }
}

// resolves after ms, or at once when signal aborts
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

export function messagesPath(key: string): string {
  return `/api/conversations/${key}/messages`;
}

// older then newer, each row once
function mergeRows(older: THistoryRowBody[], newer: THistoryRowBody[]): THistoryRowBody[] {
  const ids = new Set(newer.map((row) => row.id));

  return [...older.filter((row) => !ids.has(row.id)), ...newer];
}

// Keeps ChatRepository's state in step with the server: the conversation list, every loaded
// history and the history of each open chat. Reads of the list run one at a time, and so do the
// syncs of one history, so an older answer never lands after a newer one. A failed read of the
// list, or of an open chat's history, is tried again after firstRetryMs, doubling to maxRetryMs,
// while the stream runs (live), until a read of it succeeds.
export class ChatSync {
  readonly #api: ApiClient;
  readonly #state: MutableState<TChatState>;
  readonly #firstRetryMs: number;
  readonly #maxRetryMs: number;
  readonly #listLock = new Lock();
  readonly #historyLocks = new Map<string, Lock>();
  readonly #loadingOlder = new Set<string>();
  // what the last read failed for: LIST, or a conversation key
  readonly #failed = new Set<string>();
  // the ids with a retry loop running, at most one each, by the stream signal it runs under; a
  // loop under an aborted signal no longer holds its id
  readonly #retrying = new Map<string, AbortSignal>();

  // the signal of the session's stream while the page is visible, undefined otherwise: retries
  // run while it is not aborted
  live: TOption<AbortSignal>;

  // chat ids whose screen is open, once per open screen
  readonly openChats = new MutableState<string[]>([]);

  constructor(
    api: ApiClient,
    state: MutableState<TChatState>,
    firstRetryMs: number,
    maxRetryMs: number,
  ) {
    this.#api = api;
    this.#state = state;
    this.#firstRetryMs = firstRetryMs;
    this.#maxRetryMs = maxRetryMs;
  }

  // Reads the list; then brings every loaded history the list shows as changed, and every open
  // chat's, up to date
  async refreshList() {
    const generation = this.#state.value.generation;
    const stale = await this.#listLock.run(async () => {
      const result = await this.#api.getSignedIn("/api/conversations", SConversationsBody);

      if (result.kind !== "success") {
        this.#failed.add(LIST);
        this.#retryLater(LIST, () => this.refreshList());
        return [];
      }

      this.#failed.delete(LIST);
      const current = this.#state.value;

      if (current.generation !== generation) {
        return [];
      }

      const list = result.value.conversations;
      const keys = new Set(list.map((conversation) => conversation.conversationKey));
      const keep = <V>(map: ReadonlyMap<string, V>) =>
        new Map([...map].filter(([key]) => keys.has(key)));
      // a chat missing from the list was deleted while the stream did not say so
      const histories = keep(current.histories);
      const next: TChatState = {
        ...current,
        conversations: list,
        isListLoaded: true,
        histories,
        // a new chat's sends wait under its own id for the chat to be created
        pending: new Map([...current.pending].filter(([key]) => keys.has(key) || isNewChatId(key))),
        replies: keep(current.replies),
        typing: new Set([...current.typing].filter((key) => keys.has(key))),
        steps: keep(current.steps),
      };
      const changed = list
        .filter((conversation) => {
          const history = histories.get(conversation.conversationKey);

          if (history === undefined) {
            return this.#isOpen(next, conversation.conversationKey);
          }

          return history.revision < conversation.revision;
        })
        .map((conversation) => conversation.conversationKey);
      this.#state.value = next;

      return changed;
    });

    for (const key of stale) {
      void this.syncHistory(key);
    }
  }

  // reads the command catalog; a failed read keeps the one held
  async refreshCommands() {
    const generation = this.#state.value.generation;
    const result = await this.#api.getSignedIn("/api/commands", SCommandsBody);

    if (result.kind === "success") {
      this.#state.update((current) => {
        if (current.generation !== generation) {
          return current;
        }

        return { ...current, commands: result.value.commands };
      });
    }
  }

  // reads the contacts to mention; a failed read keeps the ones held
  async refreshMentions() {
    const generation = this.#state.value.generation;
    const result = await this.#api.getSignedIn("/api/mentions", SMentionsBody);

    if (result.kind === "success") {
      this.#state.update((current) => {
        if (current.generation !== generation) {
          return current;
        }

        return { ...current, mentions: result.value.mentions };
      });
    }
  }

  // Creates an empty plain chat and lists it below the Bella conversation, whether or not the list
  // was read; answers its key, or undefined when the server could not. Holds the list's lock, so no
  // read that started earlier drops the new chat
  createChat(): Promise<TOption<string>> {
    const generation = this.#state.value.generation;

    return this.#listLock.run(async () => {
      const result = await this.#api.postSignedIn(
        "/api/conversations",
        {},
        SConversationCreatedBody,
      );

      if (result.kind !== "success") {
        return undefined;
      }

      const key = result.value.conversationKey;
      this.#state.update((current) => {
        // the server answers the account's empty chat when it has one, which the list may hold
        // already
        if (current.generation !== generation || conversationOf(current, key) !== undefined) {
          return current;
        }

        const created: TConversationBody = {
          conversationKey: key,
          kind: PLAIN,
          revision: 0,
          rewriteRevision: 0,
        };
        const list = current.conversations;

        return { ...current, conversations: [...list.slice(0, 1), created, ...list.slice(1)] };
      });

      return key;
    });
  }

  // Brings key's history to the revision the list names: the rows after the newest one held, or
  // the newest page anew when nothing is held or a rewrite (a delete, a merge) happened since the
  // held revision. Repeats while a fetch moved the history on and it is still behind
  async syncHistory(key: string) {
    const generation = this.#state.value.generation;
    let lock = this.#historyLocks.get(key);

    if (lock === undefined) {
      lock = new Lock();
      this.#historyLocks.set(key, lock);
    }

    const synced = await lock.run(async () => {
      let previous: TOption<number>;
      let ok = true;

      while (ok) {
        const current = this.#state.value;
        const listed = conversationOf(current, key);

        if (current.generation !== generation || listed === undefined) {
          break;
        }

        const held = current.histories.get(key);

        if (
          held !== undefined &&
          (held.revision >= listed.revision || held.revision === previous)
        ) {
          break;
        }

        previous = held?.revision;

        if (
          held === undefined ||
          held.rows.length === 0 ||
          held.revision < listed.rewriteRevision
        ) {
          ok = await this.#reload(generation, key);
        } else {
          ok = await this.#fetchAfter(generation, key, held);
        }
      }

      return ok;
    });

    if (synced) {
      this.#failed.delete(key);
      return;
    }

    if (this.#isOpen(this.#state.value, key)) {
      this.#failed.add(key);
      this.#retryLater(key, () => this.syncHistory(key));
    }
  }

  // Loads the page of rows older than key's oldest, if there is one and it is not loading already
  loadOlder(key: string) {
    const current = this.#state.value;
    const before = current.histories.get(key)?.nextBefore;

    if (before === undefined || this.#loadingOlder.has(key)) {
      return;
    }

    this.#loadingOlder.add(key);
    void this.#api
      .getSignedIn(`${messagesPath(key)}?before=${before}`, SHistoryBody)
      .then((page) => {
        if (page.kind === "success") {
          this.#applyHistory(current.generation, key, false, (history) => ({
            ...history,
            rows: mergeRows(page.value.messages, history.rows),
            nextBefore: page.value.nextBefore,
          }));
        }
      })
      .finally(() => {
        this.#loadingOlder.delete(key);
      });
  }

  // whether a screen of key's chat is open; a new chat's screen shows the chat it created
  #isOpen(state: TChatState, key: string): boolean {
    return this.openChats.value.some((chatId) => keyOf(state, chatId) === key);
  }

  // Calls read after a growing delay for as long as id's last read failed, unless a loop for id
  // runs already; none while the stream does not run, and the loop ends when it stops
  #retryLater(id: string, read: () => Promise<void>) {
    const live = this.live;

    if (live === undefined || live.aborted || this.#retrying.get(id) === live) {
      return;
    }

    this.#retrying.set(id, live);
    const loop = async () => {
      let delay = this.#firstRetryMs;

      while (true) {
        await wait(delay, live);
        delay = Math.min(delay * 2, this.#maxRetryMs);

        if (!this.#failed.has(id) || live.aborted) {
          break;
        }

        await read();
      }
    };
    void loop().finally(() => {
      if (this.#retrying.get(id) === live) {
        this.#retrying.delete(id);
      }
    });
  }

  // replaces key's history with its newest page; false when the read failed
  async #reload(generation: number, key: string): Promise<boolean> {
    const page = await this.#api.getSignedIn(messagesPath(key), SHistoryBody);

    if (page.kind !== "success") {
      return false;
    }

    this.#applyHistory(generation, key, true, () => ({
      rows: page.value.messages,
      revision: page.value.revision,
      nextBefore: page.value.nextBefore,
    }));

    return true;
  }

  // Adds the rows after held's newest, page by page, and records the revision once the last page
  // arrived; reloads instead when a page shows a rewrite since held's revision. False when a read
  // failed
  async #fetchAfter(generation: number, key: string, held: THistory): Promise<boolean> {
    const rows: THistoryRowBody[] = [];
    let revision = held.revision;
    let after = held.rows.at(-1)?.id;

    while (after !== undefined) {
      const page = await this.#api.getSignedIn(`${messagesPath(key)}?after=${after}`, SHistoryBody);

      if (page.kind !== "success") {
        return false;
      }

      if (page.value.rewriteRevision > held.revision) {
        return this.#reload(generation, key);
      }

      rows.push(...page.value.messages);
      revision = page.value.revision;
      after = page.value.nextAfter;
    }

    this.#applyHistory(generation, key, false, (history) => ({
      ...history,
      rows: mergeRows(history.rows, rows),
      revision,
    }));

    return true;
  }

  // sets key's history to change of the held one (an empty one for a replace) and drops the sends
  // it now has
  #applyHistory(
    generation: number,
    key: string,
    replace: boolean,
    change: (history: THistory) => THistory,
  ) {
    const current = this.#state.value;

    if (current.generation !== generation) {
      return;
    }

    let held = current.histories.get(key);

    if (!replace && held === undefined) {
      return;
    }

    if (replace || held === undefined) {
      held = { rows: [], revision: 0, nextBefore: undefined };
    }

    const history = change(held);
    const stored = new Set(history.rows.map((row) => row.clientMessageId));
    const sends = (current.pending.get(key) ?? []).filter(
      (send) => !stored.has(send.clientMessageId),
    );
    this.#state.value = {
      ...current,
      histories: withEntry(current.histories, key, history),
      pending: withEntry(current.pending, key, sends),
    };
  }
}
