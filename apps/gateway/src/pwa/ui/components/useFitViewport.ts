import { type RefObject, useLayoutEffect } from "hono/jsx/dom";

// The screen fits the visual viewport, which the keyboard shrinks on iPhone without moving the
// layout: the keyboard's height comes off the bottom, and the top bar stays under the status bar.
// The screen's CSS takes --viewport-height and --viewport-top. A focused field the shorter screen
// hides scrolls back into view
export function useFitViewport(screen: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const element = screen.current;
    const viewport = window.visualViewport;

    if (element === null || viewport === null) {
      return;
    }

    const fit = () => {
      element.style.setProperty("--viewport-height", `${viewport.height}px`);
      element.style.setProperty("--viewport-top", `${viewport.offsetTop}px`);
      const focused = document.activeElement;

      if (
        focused instanceof HTMLElement &&
        element.contains(focused) &&
        focused.getBoundingClientRect().bottom > viewport.offsetTop + viewport.height
      ) {
        focused.scrollIntoView({ block: "nearest" });
      }
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);

    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);
}
