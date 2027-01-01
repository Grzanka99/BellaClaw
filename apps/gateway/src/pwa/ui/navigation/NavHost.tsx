/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { useStateValue } from "../components/useStateValue";
import type { Navigator, TNavEntry } from "./Navigator";
import { ScreenMotion } from "./ScreenMotion";

type TNavHostProps<T extends TNavEntry> = {
  navigator: Navigator<T>;
  // isOnTop: the screen is the one showing
  render: (entry: T, isOnTop: boolean) => Child;
};

// Draws a graph's stack. Every screen of the stack stays mounted, so one uncovered again keeps its
// scroll and fields, but only the top one shows; during a transition the screen below it shows too.
// Stack order is drawing order: a pushed screen opens over the old one, a popped screen closes over
// the one it uncovers (ScreenMotion)
export function NavHost<T extends TNavEntry>({ navigator, render }: TNavHostProps<T>) {
  const stack = useStateValue(navigator.stack);
  const transition = useStateValue(navigator.transition);
  const host = useRef<HTMLDivElement>(null);
  const [motion] = useState(() => new ScreenMotion());

  useEffect(() => navigator.listen(), []);

  useEffect(() => {
    const element = host.current;
    element?.addEventListener("click", motion.onClick, true);

    return () => element?.removeEventListener("click", motion.onClick, true);
  }, []);

  const top = stack[stack.length - 1];
  const entries = [...stack];

  if (transition?.direction === "back") {
    entries.push(transition.leaving);
  }

  useLayoutEffect(() => {
    if (transition === undefined || top === undefined) {
      return;
    }

    const moving = transition.direction === "forward" ? top : transition.leaving;
    const other = transition.direction === "forward" ? transition.leaving : top;
    const layer = host.current?.querySelector(`[data-entry="${moving.id}"]`);
    const below = host.current?.querySelector(`[data-entry="${other.id}"]`);
    const veil = layer?.querySelector(":scope > .nav-veil");

    if (
      !(layer instanceof HTMLElement) ||
      !(below instanceof HTMLElement) ||
      !(veil instanceof HTMLElement)
    ) {
      return;
    }

    const done = () => {
      if (navigator.transition.value === transition) {
        navigator.endTransition();
      }
    };

    if (transition.direction === "forward") {
      motion.open(layer, veil, below, moving.id, transition.fades, done);
    } else {
      motion.close(layer, veil, below, moving.id, transition.fades, done);
    }
  }, [transition]);

  return (
    <div ref={host} class="nav-host">
      {entries.map((entry) => {
        let classes = "nav-entry";

        if (entry !== top && entry !== transition?.leaving) {
          classes += " covered";
        }

        return (
          <div key={entry.id} data-entry={entry.id} class={classes} inert={entry !== top}>
            {render(entry, entry === top)}
            <div class="nav-veil" aria-hidden="true" />
          </div>
        );
      })}
    </div>
  );
}
