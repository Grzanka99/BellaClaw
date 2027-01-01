import type { TOption } from "@bellaclaw/shared";
import { MutableState } from "../../data/State";

// where in the app's history an entry of the browser's history is: its screen's index in the stack
const HISTORY_KEY = "bellaclaw";

// forward: the new top opens over leaving; back: leaving closes over the screen it uncovers. fades:
// the screen fades instead of growing out of, or shrinking into, what was tapped to open it, as a
// screen the app opens or closes by itself does
export type TTransition<T> = { direction: "forward" | "back"; leaving: T; fades: boolean };

export type TNavEntry = { id: number; name: string };

// Chrome's own; Safari has none
declare global {
  var CloseWatcher: TOption<new () => { onclose: TOption<() => void>; destroy: () => void }>;
}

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
  // Back on Android asks a close watcher before the history. Chrome's Back skips the history
  // entries a page added without a tap since its last history step, so a screen the app opens by
  // itself, such as a login link, would leave the app. While one is above the start, this watcher
  // takes Back and steps the history back, which nothing skips. Chrome lets a page make one without
  // a tap; over an entry Chrome would not skip it acts as plain Back
  #backWatcher: TOption<{ destroy: () => void }>;
  // the screen index a close heads for: a sheet's entries sit on their screen's index, so a step
  // by screens can land above it
  #closingTo: TOption<number>;
  // app Backs whose history step has not arrived; reopens: a tap turned the last one's screen round
  #backs = 0;
  #reopens = false;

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
      this.#backWatcher?.destroy();
      this.#backWatcher = undefined;
    };
  }

  // a tap's: from, the screen asking. Only the top screen navigates, and not while a screen opens,
  // so repeated taps push once. While the screen entry would open is closing, it turns round
  push(from: T, entry: T) {
    const stack = this.stack.value;
    const transition = this.transition.value;

    if (stack[stack.length - 1] !== from) {
      return;
    }

    if (transition === undefined) {
      this.#push(entry, false);
    } else if (transition.direction === "back" && transition.leaving.name === entry.name) {
      if (this.#backs > 0 && !this.#reopens) {
        // its history step is still on the way: the entry stays, and the step is undone on arrival
        this.#reopens = true;
        this.stack.value = [...stack, transition.leaving];
        this.transition.value = { direction: "forward", leaving: from, fades: false };
      } else {
        this.#push(transition.leaving, false);
      }
    }
  }

  // not gated: a login link can arrive at any moment
  pushNow(entry: T) {
    this.#push(entry, true);
  }

  // also while the screen opens, which then turns round. The screen closes at once; the history,
  // whose popstate WebKit delivers late, follows
  back(from: T) {
    const stack = this.stack.value;

    if (stack[stack.length - 1] === from && this.transition.value?.direction !== "back") {
      if (this.#reopens) {
        this.#reopens = false;
      } else {
        this.#backs += 1;
        history.back();
      }

      this.#pop(stack.length - 2, false);
    }
  }

  // pops entry and the screens above it, wherever it is; not gated
  close(entry: T) {
    const stack = this.stack.value;
    const index = stack.indexOf(entry);

    if (index > 0) {
      this.#closingTo = index - 1;
      history.go(index - stack.length);
    }
  }

  endTransition() {
    this.transition.value = undefined;
  }

  #push(entry: T, fades: boolean) {
    const stack = this.stack.value;
    const leaving = stack[stack.length - 1];
    this.stack.value = [...stack, entry];
    history.pushState({ [HISTORY_KEY]: stack.length }, "");
    this.#watchBack();

    if (leaving !== undefined) {
      this.transition.value = { direction: "forward", leaving, fades };
    }
  }

  // outside a tap, a close watcher takes the next Back; a closed one gives back the one Chrome
  // allows, so each Back gets its own
  #watchBack() {
    if (
      this.#backWatcher === undefined &&
      globalThis.CloseWatcher !== undefined &&
      !navigator.userActivation.isActive
    ) {
      const watcher = new globalThis.CloseWatcher();
      watcher.onclose = () => {
        this.#backWatcher = undefined;
        history.back();
      };
      this.#backWatcher = watcher;
    }
  }

  #onPopState = (event: PopStateEvent) => {
    const stack = this.stack.value;
    const top = stack.length - 1;
    const target = historyIndex(event.state);
    const closes = this.#closingTo !== undefined;

    // an app Back's step, whose screen already closed
    if (this.#backs > 0) {
      this.#backs -= 1;

      if (this.#reopens) {
        this.#reopens = false;
        history.forward();
      }

      return;
    }

    // a close landed on a sheet's entry above where it heads: on back past it
    if (this.#closingTo !== undefined) {
      if (target > this.#closingTo) {
        history.go(this.#closingTo - target);
        return;
      }

      this.#closingTo = undefined;
    }

    // Forward: the screens ahead were popped, so the history returns
    if (target > top) {
      history.go(top - target);
      return;
    }

    this.#pop(target, closes);
  };

  #pop(target: number, fades: boolean) {
    const stack = this.stack.value;
    const popped = stack.slice(target + 1);
    const leaving = popped[popped.length - 1];

    if (leaving === undefined) {
      return;
    }

    this.stack.value = stack.slice(0, target + 1);
    this.transition.value = { direction: "back", leaving, fades };

    // Back from the start leaves the app
    if (target === 0) {
      this.#backWatcher?.destroy();
      this.#backWatcher = undefined;
    } else {
      this.#watchBack();
    }

    for (const entry of popped) {
      this.#onPop(entry);
    }
  }
}
