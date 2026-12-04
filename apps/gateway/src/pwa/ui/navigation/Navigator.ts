import type { TOption } from "@bellaclaw/shared";
import { MutableState } from "../../data/State";

// where in the app's history an entry of the browser's history is: its screen's index in the stack
const HISTORY_KEY = "bellaclaw";

// forward: leaving slides a quarter to the left under the new top; back: leaving slides out to the
// right over the screen it uncovers
export type TTransition<T> = { direction: "forward" | "back"; leaving: T };

export type TNavEntry = { id: number; name: string };

let lastEntryId = 0;

// a key for a new screen, unique for the page's life
export function newEntryId(): number {
  lastEntryId += 1;

  return lastEntryId;
}

export function historyIndex(state: unknown): number {
  if (typeof state === "object" && state !== null && HISTORY_KEY in state) {
    const index = state[HISTORY_KEY];

    if (typeof index === "number") {
      return index;
    }
  }

  return 0;
}

// One navigation graph's back stack, kept in step with the browser's history, so system Back and the
// app's Back pop the same stack: each pushed screen is a history entry, and every pop goes through
// the history.
export class Navigator<T extends TNavEntry> {
  readonly stack: MutableState<T[]>;
  readonly transition = new MutableState<TOption<TTransition<T>>>(undefined);
  readonly #onPop: (entry: T) => void;

  // start: the graph's first screen. onPop: runs for each screen the history popped. A graph starts
  // fresh, so the screens another graph left in the history leave it
  constructor(start: T, onPop: (entry: T) => void) {
    this.stack = new MutableState([start]);
    this.#onPop = onPop;
    const index = historyIndex(history.state);

    if (index > 0) {
      history.go(-index);
    } else {
      history.replaceState({ [HISTORY_KEY]: 0 }, "");
    }
  }

  // follows the browser's Back and Forward; returns the cleanup
  listen(): () => void {
    window.addEventListener("popstate", this.#onPopState);

    return () => {
      window.removeEventListener("popstate", this.#onPopState);
    };
  }

  // from: the screen asking. Only the top screen navigates, and not during a transition, so
  // repeated taps push once
  push(from: T, entry: T) {
    if (this.#isResumed(from)) {
      this.pushNow(entry);
    }
  }

  // not gated: a login link can arrive at any moment
  pushNow(entry: T) {
    const stack = this.stack.value;
    const leaving = stack[stack.length - 1];
    this.stack.value = [...stack, entry];
    history.pushState({ [HISTORY_KEY]: stack.length }, "");

    if (leaving !== undefined) {
      this.transition.value = { direction: "forward", leaving };
    }
  }

  back(from: T) {
    if (this.#isResumed(from)) {
      history.back();
    }
  }

  // pops entry and the screens above it, wherever it is; not gated
  close(entry: T) {
    const stack = this.stack.value;
    const index = stack.indexOf(entry);

    if (index > 0) {
      history.go(index - stack.length);
    }
  }

  // pops every screen above the first one, then pushes entry; not gated
  replaceAboveStart(entry: T) {
    const stack = this.stack.value;

    if (stack.length === 1) {
      this.pushNow(entry);
      return;
    }

    // after this navigator's own popstate listener, which pops the stack
    window.addEventListener("popstate", () => setTimeout(() => this.pushNow(entry)), {
      once: true,
    });
    history.go(1 - stack.length);
  }

  endTransition() {
    this.transition.value = undefined;
  }

  #isResumed(entry: T): boolean {
    const stack = this.stack.value;

    return this.transition.value === undefined && stack[stack.length - 1] === entry;
  }

  #onPopState = (event: PopStateEvent) => {
    const stack = this.stack.value;
    const top = stack.length - 1;
    const target = historyIndex(event.state);

    // Forward: the screens ahead were popped, so the history returns
    if (target > top) {
      history.go(top - target);
      return;
    }

    const popped = stack.slice(target + 1);
    const leaving = popped[popped.length - 1];

    if (leaving === undefined) {
      return;
    }

    this.stack.value = stack.slice(0, target + 1);
    this.transition.value = { direction: "back", leaving };

    for (const entry of popped) {
      this.#onPop(entry);
    }
  };
}
