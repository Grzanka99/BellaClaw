import { useEffect, useState } from "hono/jsx/dom";
import type { TState } from "../../data/State";

// A state's value, drawn again when it changes. Not hono's
// useSyncExternalStore, which misses a change made between drawing and subscribing, such as a
// screen a parent's effect pushes on mount.
export function useStateValue<T>(state: TState<T>): T {
  const value = state.value;
  const [, setDraws] = useState(0);

  useEffect(() => {
    const redraw = () => setDraws((draws) => draws + 1);
    const unsubscribe = state.subscribe(redraw);

    if (!Object.is(state.value, value)) {
      redraw();
    }

    return unsubscribe;
  }, [state]);

  return value;
}
