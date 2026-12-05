import type { TOption } from "@bellaclaw/shared";
import { type RefObject, useLayoutEffect } from "hono/jsx/dom";

// how long the visual viewport stays unchanged before the keyboard counts as in place: iPhone
// focuses the field first and shrinks the viewport over several resizes while the keyboard slides in
const SETTLE_MS = 300;

// The screen fits the visual viewport, which the keyboard shrinks on iPhone without moving the
// layout: the keyboard's height comes off the bottom, and the top bar stays under the status bar.
// The screen's CSS takes --viewport-height and --viewport-top. Once the viewport settles, a focused
// field its scrolling content hides is scrolled up into view; the chat's composer sits outside that
// content and is never scrolled. The page itself never scrolls: iPhone scrolls it to reveal a
// focused field, animated while the viewport already reports where it ends, so the screen would
// jump ahead and slide back; that scroll is undone at once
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

      const hidden =
        focused.getBoundingClientRect().bottom - content.getBoundingClientRect().bottom;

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
    const unscroll = () => {
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    window.addEventListener("scroll", unscroll);

    return () => {
      clearTimeout(timer);
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      window.removeEventListener("scroll", unscroll);
    };
  }, []);
}
