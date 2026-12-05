// A value that tells its listeners when it changes. Values are immutable and replaced on change, so a change is a new value.
import type { TOption } from "@bellaclaw/shared";

export type TState<T> = {
  readonly value: T;
  subscribe: (listener: () => void) => () => void;
};

export class MutableState<T> implements TState<T> {
  #value: T;
  #listeners = new Set<() => void>();

  constructor(value: T) {
    this.#value = value;
  }

  get value(): T {
    return this.#value;
  }

  set value(next: T) {
    if (Object.is(next, this.#value)) {
      return;
    }

    this.#value = next;

    for (const listener of [...this.#listeners]) {
      listener();
    }
  }

  update(transform: (value: T) => T) {
    this.value = transform(this.#value);
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);

    return () => {
      this.#listeners.delete(listener);
    };
  };
}

// A state computed from sources: computed again when a source's value
// changed since the last read, so an unchanged state keeps its value object.
export function derived<T>(sources: TState<unknown>[], compute: () => T): TState<T> {
  let cached: TOption<{ inputs: unknown[]; value: T }>;

  return {
    get value() {
      const inputs = sources.map((source) => source.value);

      if (
        cached === undefined ||
        inputs.some((input, index) => !Object.is(input, cached?.inputs[index]))
      ) {
        cached = { inputs, value: compute() };
      }

      return cached.value;
    },
    subscribe: (listener) => {
      const unsubscribes = sources.map((source) => source.subscribe(listener));

      return () => {
        for (const unsubscribe of unsubscribes) {
          unsubscribe();
        }
      };
    },
  };
}
