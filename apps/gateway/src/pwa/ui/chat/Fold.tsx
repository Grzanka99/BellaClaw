/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { motionSpec } from "../theme/MotionSpec";

// A part that opens and closes: its height follows its content's with the default spring, clipping
// it, so the content stays in view while it closes. One that turns round mid-way moves on from
// where it is. bottom: the content's bottom corners, which the clip follows, so its rounded bottom
// edge shows the whole way. classes name its look; closed is added while it is shut
export function Fold({
  open,
  bottom,
  classes,
  children,
}: {
  open: boolean;
  bottom: string;
  classes: string;
  children: Child;
}) {
  const fold = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    fold.current?.style.setProperty("--fold-bottom", bottom);
  }, [bottom]);

  const [memo] = useState<{ open: boolean; running: TOption<Animation> }>(() => ({
    open,
    running: undefined,
  }));

  useLayoutEffect(() => {
    const element = fold.current;

    if (element === null || memo.open === open) {
      return;
    }

    memo.open = open;
    // mid-way the running move holds the height; otherwise it is where the last move ended
    let from = element.scrollHeight;

    if (open) {
      from = 0;
    }

    if (memo.running !== undefined) {
      from = element.getBoundingClientRect().height;
      memo.running.cancel();
    }

    let to = 0;

    if (open) {
      to = element.scrollHeight;
    }

    const spatial = motionSpec("--spatial-default");
    const running = element.animate([{ height: `${from}px` }, { height: `${to}px` }], spatial);
    memo.running = running;
    running.onfinish = () => {
      if (memo.running === running) {
        memo.running = undefined;
      }
    };
  }, [open]);

  let all = `fold ${classes}`;

  if (!open) {
    all += " closed";
  }

  return (
    <div ref={fold} class={all} inert={!open}>
      {children}
    </div>
  );
}

type TGrowth = {
  height: TOption<number>;
  from: number;
  to: number;
  running: TOption<Animation>;
};

// Keeps a part's height following its content with the default spring, so a row that arrives or
// unfolds grows it rather than jumps; growing is set while it moves, to clip. A change mid-way moves
// on from where it is; a render that leaves the content's height alone lets the move run on
export function useGrowWithContent(ref: { current: HTMLElement | null }) {
  const [memo] = useState<TGrowth>(() => ({
    height: undefined,
    from: 0,
    to: 0,
    running: undefined,
  }));

  useLayoutEffect(() => {
    const element = ref.current;

    // hono runs a new part's layout effects before it is in the page, where it measures 0 high
    if (element === null || !element.isConnected) {
      return;
    }

    const running = memo.running;
    let from = memo.height;
    let time: TOption<CSSNumberish | null>;

    if (running !== undefined) {
      from = element.getBoundingClientRect().height;
      time = running.currentTime;
      running.cancel();
      memo.running = undefined;
    }

    const to = element.getBoundingClientRect().height;
    memo.height = to;
    const isSameMove = running !== undefined && to === memo.to;

    if (!isSameMove && (from === undefined || Math.abs(from - to) < 0.5)) {
      element.classList.remove("growing");
      return;
    }

    if (isSameMove) {
      from = memo.from;
    }

    const next = element.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      motionSpec("--spatial-default"),
    );

    if (isSameMove && time !== undefined && time !== null) {
      next.currentTime = time;
    }

    memo.from = from ?? to;
    memo.to = to;
    memo.running = next;
    element.classList.add("growing");
    next.onfinish = () => {
      if (memo.running === next) {
        memo.running = undefined;
        element.classList.remove("growing");
      }
    };
  });
}
