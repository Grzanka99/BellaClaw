import type { TOption } from "@bellaclaw/shared";
import { useLayoutEffect, useState } from "hono/jsx/dom";
import { useTimer } from "../components/useTimer";

// entering: drawn closed this once, then it opens; shown; leaving: closing, kept where it was
export type TLeavingPhase = "entering" | "shown" | "leaving";

export type TLeavingItem<T> = { key: string | number; value: T; phase: TLeavingPhase };

// how long a part that goes stays drawn: the default spatial spring's 410 ms and a little
export const LEAVE_MS = 450;

// items, with each one that went kept where it was for LEAVE_MS, so it closes with its content in
// view. One that comes after the first render is drawn closed once, then opens; one that comes back
// while it closes opens from where it is
export function useLeavingItems<T>(
  items: T[],
  key: (item: T) => string | number,
): TLeavingItem<T>[] {
  const [memo] = useState<{
    last: TLeavingItem<T>[];
    // when each item that went started leaving
    leftAt: Map<string | number, number>;
    // the items drawn closed until the next frames
    entering: Set<string | number>;
    isFirst: boolean;
  }>(() => ({ last: [], leftAt: new Map(), entering: new Set(), isFirst: true }));
  const [, setTick] = useState(0);
  const timer = useTimer();
  const now = Date.now();
  const known = new Set(memo.last.map((item) => item.key));
  const merged: TLeavingItem<T>[] = items.map((value) => {
    const itemKey = key(value);
    let phase: TLeavingPhase = "shown";

    if (!memo.isFirst && !known.has(itemKey)) {
      memo.entering.add(itemKey);
    }

    if (memo.entering.has(itemKey)) {
      phase = "entering";
    }

    memo.leftAt.delete(itemKey);

    return { key: itemKey, value, phase };
  });
  const present = new Set(merged.map((item) => item.key));

  memo.last.forEach((old, index) => {
    if (present.has(old.key)) {
      return;
    }

    const since = memo.leftAt.get(old.key) ?? now;

    if (now - since >= LEAVE_MS) {
      memo.leftAt.delete(old.key);
      return;
    }

    memo.leftAt.set(old.key, since);
    merged.splice(Math.min(index, merged.length), 0, { ...old, phase: "leaving" });
  });

  memo.last = merged;
  memo.isFirst = false;
  const hasEntering = merged.some((item) => item.phase === "entering");
  let firstLeft: TOption<number>;

  memo.leftAt.forEach((since) => {
    if (firstLeft === undefined || since < firstLeft) {
      firstLeft = since;
    }
  });

  useLayoutEffect(() => {
    if (hasEntering) {
      // the closed style is drawn once before the opening starts
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          memo.entering.clear();
          setTick((tick) => tick + 1);
        }),
      );
    }

    if (firstLeft === undefined) {
      timer.stop();
    } else {
      timer.start(Math.max(0, firstLeft + LEAVE_MS - Date.now()), () =>
        setTick((tick) => tick + 1),
      );
    }
  });

  return merged;
}
