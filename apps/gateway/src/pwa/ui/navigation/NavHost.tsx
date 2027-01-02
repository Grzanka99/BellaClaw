/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useEffect } from "hono/jsx/dom";
import { useStateValue } from "../components/useStateValue";
import type { Navigator, TNavEntry } from "./Navigator";

type TNavHostProps<T extends TNavEntry> = {
  navigator: Navigator<T>;
  // isOnTop: the screen is the one showing
  render: (entry: T, isOnTop: boolean) => Child;
};

// Draws a graph's stack. Every screen of the stack stays mounted, so one uncovered again keeps its
// scroll and fields, but only the top one shows; during a transition the leaving screen shows too.
// Stack order is drawing order: a pushed screen slides in over the old one, a popped screen slides
// out over the one it uncovers.
export function NavHost<T extends TNavEntry>({ navigator, render }: TNavHostProps<T>) {
  const stack = useStateValue(navigator.stack);
  const transition = useStateValue(navigator.transition);

  useEffect(() => navigator.listen(), []);

  const top = stack[stack.length - 1];
  const entries = [...stack];

  if (transition?.direction === "back") {
    entries.push(transition.leaving);
  }

  return (
    <div class="nav-host">
      {entries.map((entry) => {
        let classes = "nav-entry";

        if (entry === top && transition !== undefined) {
          classes += ` enter-${transition.direction}`;
        } else if (transition !== undefined && entry === transition.leaving) {
          classes += ` exit-${transition.direction}`;
        } else if (entry !== top) {
          classes += " covered";
        }

        return (
          <div
            key={entry.id}
            class={classes}
            inert={entry !== top}
            onAnimationEnd={(event: AnimationEvent) => {
              if (entry === top && event.target === event.currentTarget) {
                navigator.endTransition();
              }
            }}
          >
            {render(entry, entry === top)}
          </div>
        );
      })}
    </div>
  );
}
