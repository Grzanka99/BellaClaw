import type { TOption } from "@bellaclaw/shared";
import { useEffect, useState } from "hono/jsx/dom";

export type TTimer = { start: (ms: number, run: () => void) => void; stop: () => void };

// One timer of a component: starting it stops the one before. hono/jsx replaces a hook's entry when
// its deps change, so an effect queued by an earlier render can still run after a later render
// replaced it, and the cleanup it returns, kept on the replaced entry, is never called. Effects that
// set state chain renders and hit this; a timer kept in the effect would keep firing on a removed
// component, which hono then draws again. It stops when the component goes away
export function useTimer(): TTimer {
  const [timer] = useState<TTimer>(() => {
    let id: TOption<ReturnType<typeof setTimeout>>;

    return {
      start: (ms, run) => {
        clearTimeout(id);
        id = setTimeout(run, ms);
      },
      stop: () => {
        clearTimeout(id);
        id = undefined;
      },
    };
  });

  useEffect(() => timer.stop, []);

  return timer;
}
