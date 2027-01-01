/** @jsxImportSource hono/jsx/dom */
import { useLayoutEffect, useRef } from "hono/jsx/dom";

// The thinking gem: a shape that morphs gem, soft burst, four-sided cookie, pentagon over 2.6 s
// while it turns once every 7.8 s, size px across. Still, or under reduced motion, a gem that holds.
// It pauses while off screen
export function ThinkingShape({ size, still = false }: { size: number; still?: boolean }) {
  const shape = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    shape.current?.style.setProperty("--d", `${size}px`);
  }, [size]);

  useLayoutEffect(() => {
    const element = shape.current;

    if (element === null || still) {
      return;
    }

    const watch = new IntersectionObserver(([entry]) => {
      element.classList.toggle("away", entry?.isIntersecting === false);
    });
    watch.observe(element);

    return () => {
      watch.disconnect();
    };
  }, [still]);

  let classes = "thinking-shape";

  if (still) {
    classes += " still";
  }

  return <span ref={shape} class={classes} aria-hidden="true" />;
}
