/** @jsxImportSource hono/jsx/dom */
import { useEffect, useRef, useState } from "hono/jsx/dom";
import type { TFact } from "../../../model/Fact";
import { strings } from "../../../strings";
import { Spinner } from "../../components/Buttons";
import { Icon } from "../../components/Icon";
import { formatDate } from "../../components/TimeFormat";

const CLOSE_DISTANCE_PX = 40;
const RISE_MS = 380;
const SETTLE_MS = 200;

// The open fact over the bottom of the cloud: when it was learned, its whole text (scrolling when
// long) and Forget, which a spinner replaces while the forget runs. No scrim: the cloud stays
// usable above it. It rises in when a fact opens (not with reduced motion); a drag down past
// CLOSE_DISTANCE_PX closes it, from anywhere on it but a long text, which scrolls
export function FactSheet({
  fact,
  isForgetting,
  isForgetFailed,
  onForget,
  onClose,
}: {
  fact: TFact;
  isForgetting: boolean;
  isForgetFailed: boolean;
  onForget: () => void;
  onClose: () => void;
}) {
  const sheet = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // what the drag handlers read: the latest close and whether a forget runs
  const [latest] = useState({ onClose, isForgetting });
  latest.onClose = onClose;
  latest.isForgetting = isForgetting;

  useEffect(() => {
    const element = sheet.current;

    if (element === null) {
      return;
    }

    element.style.translate = "";
    body.current?.scrollTo(0, 0);

    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      element.animate(
        [
          { transform: "translateY(100%)", opacity: 0 },
          { transform: "translateY(-7px)", opacity: 1, offset: 0.7 },
          { transform: "none", opacity: 1 },
        ],
        { duration: RISE_MS, easing: "ease-out" },
      );
    }
  }, [fact.id]);

  // a long text scrolls under the finger; any other part of the sheet drags it
  useEffect(() => {
    const element = body.current;

    if (element === null) {
      return;
    }

    const resizes = new ResizeObserver(() => {
      element.classList.toggle("scrolls", element.scrollHeight > element.clientHeight);
    });
    resizes.observe(element);

    return () => {
      resizes.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = sheet.current;

    if (element === null) {
      return;
    }

    let start: number | undefined;
    let distance = 0;
    const onDown = (event: PointerEvent) => {
      const target = event.target;

      if (
        latest.isForgetting ||
        !(target instanceof Element) ||
        target.closest("button, .fact-body.scrolls") !== null
      ) {
        return;
      }

      start = event.clientY;
      distance = 0;
      element.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (start !== undefined) {
        distance = Math.max(0, event.clientY - start);
        element.style.translate = `0 ${distance}px`;
      }
    };
    const onUp = () => {
      if (start === undefined) {
        return;
      }

      start = undefined;

      if (distance > CLOSE_DISTANCE_PX) {
        latest.onClose();
        return;
      }

      element.style.translate = "";
      element.animate([{ translate: `0 ${distance}px` }, { translate: "0 0" }], {
        duration: SETTLE_MS,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
      });
    };
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onUp);
    element.addEventListener("pointercancel", onUp);

    return () => {
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onUp);
      element.removeEventListener("pointercancel", onUp);
    };
  }, []);

  let classes = "fact-sheet";

  if (fact.isEssential) {
    classes += " essential";
  }

  let action = (
    <button class="forget-button" type="button" onClick={onForget}>
      <Icon name="delete" />
      {strings.memories_forget}
    </button>
  );

  if (isForgetting) {
    action = (
      <output aria-label={strings.memories_forgetting}>
        <Spinner />
      </output>
    );
  }

  return (
    <article ref={sheet} class={classes}>
      <div ref={body} class="fact-body" aria-live="polite">
        <p class="fact-learned">{strings.memories_learned(formatDate(fact.learnedAt))}</p>
        <p class="fact-text">{fact.text}</p>
      </div>
      <div class="fact-actions">
        {action}
        {isForgetFailed && <p class="error-text">{strings.memories_forget_failed}</p>}
      </div>
    </article>
  );
}
