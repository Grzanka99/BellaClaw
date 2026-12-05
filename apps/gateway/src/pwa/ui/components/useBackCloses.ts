import { useEffect } from "hono/jsx/dom";

const SHEET_KEY = "sheet";

let lastSheet = 0;

function sheetOf(state: unknown): unknown {
  if (typeof state === "object" && state !== null && SHEET_KEY in state) {
    return state[SHEET_KEY];
  }

  return undefined;
}

// While isOpen, a sheet is a history entry of its own on the screen's index, so system Back runs
// close instead of leaving the screen; closed another way, the sheet's entry goes back out of the
// history. The navigator ignores a pop that keeps its top screen. A sheet entry a screen pushed
// over is taken over by the next sheet opened on it, so no dead entry is left for Back
export function useBackCloses(isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    lastSheet += 1;
    const sheet = lastSheet;
    const state = { ...history.state, [SHEET_KEY]: sheet };

    if (sheetOf(history.state) === undefined) {
      history.pushState(state, "");
    } else {
      history.replaceState(state, "");
    }

    let isPopped = false;
    const onPop = () => {
      isPopped = true;
      close();
    };
    window.addEventListener("popstate", onPop, { once: true });

    return () => {
      window.removeEventListener("popstate", onPop);

      if (!isPopped && sheetOf(history.state) === sheet) {
        history.back();
      }
    };
  }, [isOpen]);
}
