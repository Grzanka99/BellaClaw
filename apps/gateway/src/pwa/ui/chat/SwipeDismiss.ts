import type { TOption } from "@bellaclaw/shared";
import { useState } from "hono/jsx/dom";
import { EMPHASIZED } from "./FoldingCard";

// a swipe past this share of the element's width dismisses it
const DISMISS_SHARE = 0.4;

// Pointer handlers that let a swipe either way move the element while enabled and, past 40 % of its
// width, carry it away and call onDismiss; a shorter one springs back. wasSwipe: the last gesture
// moved it, so its click is no tap
export function useSwipeDismiss(
  element: { current: HTMLElement | null },
  enabled: boolean,
  onDismiss: () => void,
) {
  const [swipe] = useState<{
    current: TOption<{ pointerId: number; startX: number; dx: number }>;
    swiped: boolean;
  }>(() => ({ current: undefined, swiped: false }));

  const settle = (target: HTMLElement, dx: number) => {
    if (Math.abs(dx) < target.offsetWidth * DISMISS_SHARE) {
      target.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
        duration: 200,
        easing: EMPHASIZED,
      });
      target.style.transform = "";
      return;
    }

    const away = Math.sign(dx) * target.offsetWidth * 1.2;
    target.animate([{ transform: `translateX(${dx}px)` }, { transform: `translateX(${away}px)` }], {
      duration: 200,
      easing: EMPHASIZED,
      fill: "forwards",
    }).onfinish = onDismiss;
  };

  const end = (dx: TOption<number>) => {
    const current = swipe.current;
    const target = element.current;
    swipe.current = undefined;

    if (current !== undefined && target !== null) {
      settle(target, dx ?? current.dx);
    }
  };

  return {
    wasSwipe: () => swipe.swiped,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        swipe.swiped = false;

        if (enabled) {
          swipe.current = { pointerId: event.pointerId, startX: event.clientX, dx: 0 };
        }
      },
      onPointerMove: (event: PointerEvent) => {
        const current = swipe.current;
        const target = element.current;

        if (current === undefined || current.pointerId !== event.pointerId || target === null) {
          return;
        }

        current.dx = event.clientX - current.startX;

        if (Math.abs(current.dx) > 8) {
          swipe.swiped = true;
          target.setPointerCapture(event.pointerId);
        }

        target.style.transform = `translateX(${current.dx}px)`;
      },
      onPointerUp: () => end(undefined),
      onPointerCancel: () => end(0),
    },
  };
}
