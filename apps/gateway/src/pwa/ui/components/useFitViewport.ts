import type { TOption } from "@bellaclaw/shared";
import { type RefObject, useLayoutEffect } from "hono/jsx/dom";

// how long the visual viewport stays unchanged before the keyboard counts as in place: iPhone
// focuses the field first and shrinks the viewport over several resizes while the keyboard slides in
const SETTLE_MS = 300;

// The screen fits the visual viewport, which the keyboard shrinks on iPhone without moving the
// layout: the keyboard's height comes off the bottom, and the top bar stays under the status bar.
// The screen's CSS takes --viewport-height and --viewport-top. Once the viewport settles, a focused
// field its scrolling content, or that content's bottom scroll padding, hides is scrolled up into
// view; the chat's composer sits outside that content and is never scrolled
export function useFitViewport(screen: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const element = screen.current;
    const viewport = window.visualViewport;

    if (element === null || viewport === null) {
      return;
    }

    let timer: TOption<ReturnType<typeof setTimeout>>;
    const reveal = () => {
      const focused = document.activeElement;

      if (!(focused instanceof HTMLElement) || !element.contains(focused)) {
        return;
      }

      const content = focused.closest(".screen-content");

      if (content === null) {
        return;
      }

      // the content's bottom scroll padding is where a fade lies over it
      const bottom =
        content.getBoundingClientRect().bottom -
        (Number.parseFloat(getComputedStyle(content).scrollPaddingBottom) || 0);
      const hidden = focused.getBoundingClientRect().bottom - bottom;

      if (hidden > 0) {
        content.scrollTop += hidden;
      }
    };
    const fit = () => {
      element.style.setProperty("--viewport-height", `${viewport.height}px`);
      element.style.setProperty("--viewport-top", `${viewport.offsetTop}px`);
      clearTimeout(timer);
      timer = setTimeout(reveal, SETTLE_MS);
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);

    return () => {
      clearTimeout(timer);
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);
}
