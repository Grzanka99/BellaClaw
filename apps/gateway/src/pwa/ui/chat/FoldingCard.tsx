/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { Icon } from "../components/Icon";

// Material 3's emphasized easing, and its emphasized accelerate easing for the card closing
export const EMPHASIZED = "cubic-bezier(0.2, 0, 0, 1)";
const EMPHASIZED_ACCELERATE = "cubic-bezier(0.3, 0, 0.8, 0.15)";

// a row starts fading in this long after the card starts opening, each next row a stagger later
const ROW_DELAY_MS = 150;
const ROW_STAGGER_MS = 40;
const ROW_FADE_MS = 200;

// A row of a folding card's body showing, rising into place
export const ROW_SHOWING: Keyframe[] = [
  { opacity: 0, transform: "translateY(8px)" },
  { opacity: 1, transform: "none" },
];

type TFoldingCardProps = {
  open: boolean;
  clickable: boolean;
  onClick: () => void;
  header: Child;
  // the body's rows, each with the class folding-row
  body: Child;
};

// A card folded to its header chip that opens to full width with its body below. Opening grows one
// box from the chip to full width and down, and closing shrinks it back; the body's rows fade in
// one after another. A tap on the header calls onClick while clickable. The header stays in place as
// the card grows: the rows below move instead.
export function FoldingCard({ open, clickable, onClick, header, body }: TFoldingCardProps) {
  const card = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLButtonElement>(null);
  // the body stays while the card closes
  const [isClosing, setClosing] = useState(false);
  // what the last change saw, and the animations it runs
  const [last] = useState<{ open: boolean; running: Animation[] }>(() => ({ open, running: [] }));

  useLayoutEffect(() => {
    const element = card.current;
    const chip = head.current;

    if (last.open === open || element === null || chip === null) {
      return;
    }

    last.open = open;

    for (const animation of last.running) {
      animation.cancel();
    }

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setClosing(false);
      return;
    }

    const folded = { width: `${chip.offsetWidth}px`, height: `${chip.offsetHeight}px` };
    const full = { width: `${element.offsetWidth}px`, height: `${element.offsetHeight}px` };
    const rows = [...element.querySelectorAll(".folding-row")];

    if (open) {
      setClosing(false);
      last.running = [
        element.animate([folded, full], { duration: 450, easing: EMPHASIZED }),
        ...rows.map((row, index) =>
          row.animate(ROW_SHOWING, {
            duration: ROW_FADE_MS,
            delay: ROW_DELAY_MS + ROW_STAGGER_MS * index,
            easing: EMPHASIZED,
            fill: "backwards",
          }),
        ),
      ];
      return;
    }

    setClosing(true);
    const fades = rows.map((row) =>
      row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: "forwards" }),
    );
    const shrink = element.animate([full, folded], {
      duration: 250,
      delay: 100,
      easing: EMPHASIZED_ACCELERATE,
      fill: "forwards",
    });
    last.running = [...fades, shrink];
    shrink.onfinish = () => {
      setClosing(false);

      for (const animation of last.running) {
        animation.cancel();
      }

      last.running = [];
    };
  }, [open]);

  let classes = "folding-card";

  if (open || isClosing) {
    classes += " open";
  }

  return (
    <div ref={card} class={classes}>
      <button
        ref={head}
        class="folding-card-header"
        type="button"
        disabled={!clickable}
        aria-expanded={String(open)}
        onClick={onClick}
      >
        {header}
      </button>
      {(open || isClosing) && body}
    </div>
  );
}

// the fold chevron, turned up while expanded
export function FoldChevron({ expanded, label }: { expanded: boolean; label: string }) {
  let classes = "fold-chevron";

  if (expanded) {
    classes += " up";
  }

  return (
    <span class={classes} role="img" aria-label={label}>
      <Icon name="expand_more" />
    </span>
  );
}
