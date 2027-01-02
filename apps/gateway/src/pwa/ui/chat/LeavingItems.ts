import type { TOption } from "@bellaclaw/shared";
import { useEffect, useLayoutEffect, useState } from "hono/jsx/dom";
import { useTimer } from "../components/useTimer";
import { motionSpec } from "../theme/MotionSpec";

// entering: drawn closed this once, then it opens; shown; leaving: closing, kept where it was
export type TLeavingPhase = "entering" | "shown" | "leaving";

export type TLeavingItem<T> = { key: string | number; value: T; phase: TLeavingPhase };

// how long a part that goes stays drawn past the default spatial spring, which closes it
const LEAVE_SLACK_MS = 40;

// items, with each one that went kept where it was until its fold closed (the default spatial
// spring and a little), so it closes with its content in view. One that comes after the first
// render is drawn closed once, then opens; one that comes back while it closes opens from where
// it is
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
    // the frame those wait for
    frame: TOption<number>;
    isFirst: boolean;
  }>(() => ({
    last: [],
    leftAt: new Map(),
    entering: new Set(),
    frame: undefined,
    isFirst: true,
  }));
  const [, setTick] = useState(0);
  const timer = useTimer();
  const now = Date.now();
  const leaveMs = motionSpec("--spatial-default").duration + LEAVE_SLACK_MS;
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

    if (now - since >= leaveMs) {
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
    cancelFrame(memo);

    if (hasEntering) {
      // the closed style is drawn once before the opening starts
      memo.frame = requestAnimationFrame(() => {
        memo.frame = requestAnimationFrame(() => {
          memo.frame = undefined;
          memo.entering.clear();
          setTick((tick) => tick + 1);
        });
      });
    }

    if (firstLeft === undefined) {
      timer.stop();
    } else {
      timer.start(Math.max(0, firstLeft + leaveMs - Date.now()), () => setTick((tick) => tick + 1));
    }
  });

  useEffect(() => () => cancelFrame(memo), []);

  return merged;
}

function cancelFrame(memo: { frame: TOption<number> }) {
  if (memo.frame !== undefined) {
    cancelAnimationFrame(memo.frame);
    memo.frame = undefined;
  }
}
