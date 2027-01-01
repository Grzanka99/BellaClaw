import type { TOption } from "@bellaclaw/shared";
import { motionSpec } from "../theme/MotionSpec";

// the whole screen as a clip, so the clip can grow from a box and shrink back into it
const FULL = "inset(0px round 0px)";
// What a copy takes from each part of what was tapped: its size and all that it inherits or can
// take from rules naming the thing's ancestors; the rest its classes give it
const LOOK = [
  "box-sizing",
  "width",
  "height",
  "display",
  "flex-direction",
  "align-items",
  "justify-content",
  "gap",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "background-color",
  "color",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-stretch",
  "font-variation-settings",
  "letter-spacing",
  "line-height",
  "text-align",
  "white-space",
  "text-overflow",
];

type TLook = { clip: string; opacity: number; veil: number };

// Opens a screen out of what was tapped and closes it back into it: the screen's clip grows from
// that thing's box, under a veil that looks exactly like that thing and fades. A screen opened or
// closed any other way, or whose thing is gone or not wholly on screen, fades. Either motion turns
// round from where it is. Only clip-path and opacity move.
export class ScreenMotion {
  // the last tap, read when its handler opens a screen
  #tapped: TOption<{ element: HTMLElement; isWhole: boolean }>;
  // what was tapped to open each screen, by the screen's entry id
  readonly #origins = new Map<number, HTMLElement>();
  // a close waiting for the uncovered screen's first frames
  #waiting: TOption<number>;

  onClick = (event: Event) => {
    const element = event.target instanceof Element ? event.target.closest("button") : null;

    if (element instanceof HTMLElement) {
      this.#tapped = { element, isWhole: isWholeOnScreen(element) };
    }
  };

  // layer: the opening screen's, with its veil
  open(layer: HTMLElement, veil: HTMLElement, id: number, fades: boolean, onDone: () => void) {
    const tapped = this.#tapped;
    this.#tapped = undefined;

    // a close turned round before it began: the screen is still open
    if (this.#waiting !== undefined) {
      cancelAnimationFrame(this.#waiting);
      this.#waiting = undefined;
      onDone();
      return;
    }

    let origin: TOption<HTMLElement>;

    if (!fades && tapped !== undefined) {
      this.#origins.set(id, tapped.element);

      if (tapped.isWhole) {
        origin = tapped.element;
      }
    }

    let from: TLook;

    if (layer.getAnimations().length > 0 || veil.getAnimations().length > 0) {
      from = stop(layer, veil);
    } else if (origin !== undefined) {
      from = { clip: box(origin, layer), opacity: 1, veil: 1 };
      dress(veil, origin, layer);
    } else {
      from = { clip: FULL, opacity: 0, veil: 0 };
    }

    const effects = motionSpec("--effects-default");
    const moves = [
      layer.animate({ clipPath: [from.clip, FULL] }, motionSpec("--spatial-slow")),
      layer.animate({ opacity: [from.opacity, 1] }, effects),
      veil.animate({ opacity: [from.veil, 0] }, { ...effects, fill: "forwards" }),
    ];
    focusTitle(layer);
    finish(moves, () => {
      for (const move of moves) {
        move.cancel();
      }

      undress(veil);
      onDone();
    });
  }

  // layer: the closing screen's, with its veil; top: the screen it uncovers
  close(
    layer: HTMLElement,
    veil: HTMLElement,
    top: HTMLElement,
    id: number,
    fades: boolean,
    onDone: () => void,
  ) {
    const tapped = this.#origins.get(id);
    this.#origins.delete(id);

    // The uncovered screen's parts may turn visible with a transition (Fold), which starts on the
    // next frame and shows on the one after; until then the screen stays open, and what was tapped
    // can take neither focus nor the closing screen
    this.#waiting = requestAnimationFrame(() => {
      this.#waiting = requestAnimationFrame(() => {
        this.#waiting = undefined;
        let origin: TOption<HTMLElement>;

        if (tapped !== undefined && top.contains(tapped)) {
          tapped.focus({ preventScroll: true });

          if (!fades && isWholeOnScreen(tapped)) {
            origin = tapped;
          }
        }

        this.#shrink(layer, veil, origin, onDone);
      });
    });
  }

  #shrink(layer: HTMLElement, veil: HTMLElement, origin: TOption<HTMLElement>, onDone: () => void) {
    let from: TLook = { clip: FULL, opacity: 1, veil: 0 };

    if (layer.getAnimations().length > 0 || veil.getAnimations().length > 0) {
      from = stop(layer, veil);
    }

    const effects = motionSpec("--effects-default");
    let moves: Animation[];

    if (origin !== undefined) {
      if (veil.childElementCount === 0) {
        dress(veil, origin, layer);
      }

      // No bounce: past its end the clip would be smaller than the thing it closes into
      const slow = motionSpec("--spatial-slow");
      const easing = motionSpec("--effects-slow").easing;
      moves = [
        layer.animate(
          { clipPath: [from.clip, box(origin, layer)], opacity: [from.opacity, 1] },
          { duration: slow.duration, easing, fill: "forwards" },
        ),
        // The screen stays seen while it closes; the thing takes over before the clip reaches it
        veil.animate(
          { opacity: [from.veil, 1] },
          { ...effects, delay: (slow.duration - effects.duration) / 2, fill: "both" },
        ),
      ];
    } else {
      moves = [
        layer.animate(
          { clipPath: [from.clip, from.clip], opacity: [from.opacity, 0] },
          { ...effects, fill: "forwards" },
        ),
      ];
    }

    finish(moves, onDone);
  }
}

// Runs then once every move ended; a move cancelled to turn round never ends
function finish(moves: Animation[], then: () => void) {
  Promise.all(moves.map((move) => move.finished)).then(then, () => {});
}

// where a screen is right now, so it can turn round from there
function stop(layer: HTMLElement, veil: HTMLElement): TLook {
  const computed = getComputedStyle(layer);
  const look = {
    clip: computed.clipPath,
    opacity: Number(computed.opacity),
    veil: Number(getComputedStyle(veil).opacity),
  };

  for (const move of [...layer.getAnimations(), ...veil.getAnimations()]) {
    move.cancel();
  }

  return look;
}

// The element's box inside the layer, with its corners, as a clip
function box(element: HTMLElement, layer: HTMLElement): string {
  const at = element.getBoundingClientRect();
  const frame = layer.getBoundingClientRect();
  const computed = getComputedStyle(element);
  const most = Math.min(at.width, at.height) / 2;
  const corners = [
    computed.borderTopLeftRadius,
    computed.borderTopRightRadius,
    computed.borderBottomRightRadius,
    computed.borderBottomLeftRadius,
  ].map((radius) => {
    const first = radius.split(" ")[0] ?? "0";
    let px = Number.parseFloat(first) || 0;

    if (first.endsWith("%")) {
      px = (px * Math.min(at.width, at.height)) / 100;
    }

    return `${Math.min(px, most)}px`;
  });

  return `inset(${at.top - frame.top}px ${frame.right - at.right}px ${frame.bottom - at.bottom}px ${at.left - frame.left}px round ${corners.join(" ")})`;
}

// Whether every edge of the element is on screen and uncovered, so a screen can grow out of it
function isWholeOnScreen(element: HTMLElement): boolean {
  const at = element.getBoundingClientRect();

  if (at.width === 0 || at.height === 0) {
    return false;
  }

  const middleX = at.left + at.width / 2;
  const middleY = at.top + at.height / 2;
  const points = [
    [middleX, middleY],
    [middleX, at.top + 2],
    [middleX, at.bottom - 2],
    [at.left + 2, middleY],
    [at.right - 2, middleY],
  ];

  return points.every(([x = 0, y = 0]) => {
    const hit = document.elementFromPoint(x, y);

    return hit !== null && element.contains(hit);
  });
}

// Fills the veil with a copy of the element in its place, over the colours behind it
function dress(veil: HTMLElement, element: HTMLElement, layer: HTMLElement) {
  const twin = element.cloneNode(true);

  if (!(twin instanceof HTMLElement)) {
    return;
  }

  const sources = [element, ...element.querySelectorAll("*")];
  const copies = [twin, ...twin.querySelectorAll("*")];

  sources.forEach((source, index) => {
    const copy = copies[index];

    if (copy instanceof HTMLElement || copy instanceof SVGElement) {
      const computed = getComputedStyle(source);

      for (const name of LOOK) {
        copy.style.setProperty(name, computed.getPropertyValue(name));
      }

      copy.style.animation = "none";
    }
  });

  const at = element.getBoundingClientRect();
  const frame = layer.getBoundingClientRect();
  Object.assign(twin.style, {
    position: "absolute",
    inset: "auto",
    left: `${at.left - frame.left}px`,
    top: `${at.top - frame.top}px`,
    margin: "0",
    transform: "none",
    boxShadow: "none",
  });
  veil.style.background = surface(element);
  veil.replaceChildren(twin);
}

function undress(veil: HTMLElement) {
  veil.replaceChildren();
  veil.removeAttribute("style");
}

// The element's background over its ancestors', down to the first solid one, as layers
function surface(element: HTMLElement): string {
  const colours: string[] = [];

  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const colour = getComputedStyle(node).backgroundColor;
    const opacity = alpha(colour);

    if (opacity > 0) {
      colours.push(colour);

      if (opacity >= 1) {
        break;
      }
    }
  }

  const base = colours.pop() ?? "transparent";

  return [...colours.map((colour) => `linear-gradient(${colour}, ${colour})`), base].join(", ");
}

// a computed colour's alpha: "rgb(…)", "rgba(…, a)" or, mixed, "color(srgb … / a)"
function alpha(colour: string): number {
  if (colour.includes("/")) {
    return Number.parseFloat(colour.slice(colour.lastIndexOf("/") + 1));
  }

  if (colour.startsWith("rgba(")) {
    return Number.parseFloat(colour.slice(colour.lastIndexOf(",") + 1));
  }

  return 1;
}

// Screen readers and the keyboard start at the opened screen's title, else at its first button
// (Back), never at a field, which would open the keyboard; the veil's copy is no part of the screen
function focusTitle(layer: HTMLElement) {
  const title = layer.querySelector(":scope > :not(.nav-veil) h1");

  if (title instanceof HTMLElement) {
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  } else {
    layer
      .querySelector<HTMLElement>(":scope > :not(.nav-veil) button")
      ?.focus({ preventScroll: true });
  }
}
