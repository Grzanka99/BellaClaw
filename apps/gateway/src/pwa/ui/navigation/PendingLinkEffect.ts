import { useEffect } from "hono/jsx/dom";
import type { Navigator, TNavEntry } from "./Navigator";

// Opens the link confirmation when a login link starts waiting. Not gated: a link can arrive at any
// moment, and the confirmation is pushed once. createEntry: the confirmation's screen
export function usePendingLink<T extends TNavEntry>(
  navigator: Navigator<T>,
  hasPendingLink: boolean,
  createEntry: () => T,
) {
  useEffect(() => {
    const stack = navigator.stack.value;

    if (hasPendingLink && stack[stack.length - 1]?.name !== "link") {
      navigator.pushNow(createEntry());
    }
  }, [hasPendingLink]);
}
