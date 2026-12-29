/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useRef, useState } from "hono/jsx/dom";
import type { TFact, TFactLink } from "../../../model/Fact";
import { strings } from "../../../strings";
import { CloudCamera, CloudProjection, hitTest, project } from "./CloudProjection";

const TAP_SLOP_PX = 5;
const MAX_PIXEL_RATIO = 3;
const TAU = Math.PI * 2;

type TCloudEvents = { onTap: (id: TOption<number>) => void; onGesture: () => void };

// The cloud's facts as flat arrays for the drawing loop, with their links as index pairs and the
// projection buffers
class CloudGeometry {
  readonly ids: number[];
  readonly points: Float64Array;
  readonly essential: Uint8Array;
  readonly projection: CloudProjection;
  readonly linkFrom: Int32Array;
  readonly linkTo: Int32Array;

  constructor(facts: TFact[], links: TFactLink[]) {
    this.ids = facts.map((fact) => fact.id);
    this.points = Float64Array.from(facts.flatMap((fact) => [fact.x, fact.y, fact.z]));
    this.essential = Uint8Array.from(facts.map((fact) => Number(fact.isEssential)));
    this.projection = new CloudProjection(facts.length);
    const indexOf = new Map(this.ids.map((id, index) => [id, index]));
    this.linkFrom = Int32Array.from(links, (link) => indexOf.get(link.source) ?? 0);
    this.linkTo = Int32Array.from(links, (link) => indexOf.get(link.target) ?? 0);
  }
}

// The cloud on its canvas, outside hono's rendering: a gesture or a coast only draws a frame. A
// drag spins it, a pinch zooms it, a release while it moves lets it coast (not with reduced
// motion), a tap picks the nearest dot or none
class CloudView {
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  readonly #camera = new CloudCamera();
  readonly #events: TCloudEvents;
  readonly #touches = new Map<number, { x: number; y: number }>();
  readonly #reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  readonly #darkMode = matchMedia("(prefers-color-scheme: dark)");
  readonly #resizes: ResizeObserver;
  readonly #themes: MutationObserver;
  #geometry = new CloudGeometry([], []);
  #selected = -1;
  #width = 0;
  #height = 0;
  #frame = 0;
  #coast = 0;
  #lastCoastAt = 0;
  #down = { x: 0, y: 0 };
  #isMoved = false;
  #span = 0;
  #dot = "";
  #essential = "";
  #essentialCore = "";

  constructor(canvas: HTMLCanvasElement, events: TCloudEvents) {
    this.#canvas = canvas;
    const context = canvas.getContext("2d");

    if (context === null) {
      throw new Error("No 2D canvas");
    }

    this.#context = context;
    this.#events = events;
    this.#readColors();
    this.#resizes = new ResizeObserver(() => this.#resize());
    this.#resizes.observe(canvas);
    // the theme mode is the root's data-theme, or the system's
    this.#themes = new MutationObserver(() => this.#readColors());
    this.#themes.observe(document.documentElement, { attributes: true });
    this.#darkMode.addEventListener("change", this.#onSchemeChange);
    canvas.addEventListener("pointerdown", this.#onDown);
    canvas.addEventListener("pointermove", this.#onMove);
    canvas.addEventListener("pointerup", this.#onUp);
    canvas.addEventListener("pointercancel", this.#onCancel);
  }

  setCloud(facts: TFact[], links: TFactLink[]) {
    this.#geometry = new CloudGeometry(facts, links);
    this.invalidate();
  }

  select(id: TOption<number>) {
    this.#selected = -1;

    if (id !== undefined) {
      this.#selected = this.#geometry.ids.indexOf(id);
    }

    this.invalidate();
  }

  invalidate() {
    if (this.#frame === 0) {
      this.#frame = requestAnimationFrame(this.#draw);
    }
  }

  destroy() {
    cancelAnimationFrame(this.#frame);
    cancelAnimationFrame(this.#coast);
    this.#resizes.disconnect();
    this.#themes.disconnect();
    this.#darkMode.removeEventListener("change", this.#onSchemeChange);
  }

  #onSchemeChange = () => {
    this.#readColors();
  };

  #readColors() {
    const computed = getComputedStyle(this.#canvas);
    this.#dot = computed.getPropertyValue("--primary").trim();
    this.#essential = computed.getPropertyValue("--tertiary").trim();
    this.#essentialCore = computed.getPropertyValue("--tertiary-container").trim();
    this.invalidate();
  }

  #resize() {
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    this.#width = this.#canvas.clientWidth;
    this.#height = this.#canvas.clientHeight;
    this.#canvas.width = Math.round(this.#width * ratio);
    this.#canvas.height = Math.round(this.#height * ratio);
    this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.invalidate();
  }

  #stopCoast() {
    cancelAnimationFrame(this.#coast);
    this.#coast = 0;
    this.#camera.stop();
  }

  #onDown = (event: PointerEvent) => {
    this.#stopCoast();
    this.#canvas.setPointerCapture(event.pointerId);
    this.#touches.set(event.pointerId, { x: event.offsetX, y: event.offsetY });

    if (this.#touches.size === 1) {
      this.#down = { x: event.offsetX, y: event.offsetY };
      this.#isMoved = false;
    } else {
      this.#isMoved = true;
      this.#span = this.#spread();
    }
  };

  #onMove = (event: PointerEvent) => {
    const previous = this.#touches.get(event.pointerId);

    if (previous === undefined) {
      return;
    }

    const x = event.offsetX;
    const y = event.offsetY;

    if (
      !this.#isMoved &&
      Math.hypot(x - this.#down.x, y - this.#down.y) < TAP_SLOP_PX &&
      this.#touches.size === 1
    ) {
      return;
    }

    this.#isMoved = true;
    this.#touches.set(event.pointerId, { x, y });

    if (this.#touches.size >= 2) {
      const span = this.#spread();
      this.#camera.pinch(span / Math.max(1, this.#span));
      this.#span = span;
    } else {
      this.#camera.drag(x - previous.x, y - previous.y, event.timeStamp);
    }

    this.#events.onGesture();
    this.invalidate();
  };

  #onUp = (event: PointerEvent) => {
    this.#touches.delete(event.pointerId);

    if (this.#touches.size > 0) {
      this.#span = this.#spread();
      return;
    }

    if (!this.#isMoved) {
      const hit = hitTest(this.#geometry.projection, event.offsetX, event.offsetY);
      this.#events.onTap(this.#geometry.ids[hit]);
    } else if (!this.#reducedMotion.matches && this.#camera.canCoast(event.timeStamp)) {
      this.#lastCoastAt = event.timeStamp;
      this.#coast = requestAnimationFrame(this.#coastFrame);
    }
  };

  #onCancel = (event: PointerEvent) => {
    this.#touches.delete(event.pointerId);
    this.#isMoved = true;
  };

  #coastFrame = (time: number) => {
    const isMoving = this.#camera.coast(Math.max(0, time - this.#lastCoastAt));
    this.#lastCoastAt = time;
    this.invalidate();
    this.#coast = 0;

    if (isMoving) {
      this.#coast = requestAnimationFrame(this.#coastFrame);
    }
  };

  // the distance between the first two fingers down
  #spread(): number {
    const [first, second] = this.#touches.values();

    if (first === undefined || second === undefined) {
      return 0;
    }

    return Math.hypot(first.x - second.x, first.y - second.y);
  }

  #draw = () => {
    this.#frame = 0;
    const context = this.#context;
    const geometry = this.#geometry;
    const projection = geometry.projection;
    const selected = this.#selected;
    context.clearRect(0, 0, this.#width, this.#height);

    if (this.#width === 0 || this.#height === 0) {
      return;
    }

    project(
      geometry.points,
      geometry.essential,
      this.#camera,
      this.#width,
      this.#height,
      projection,
    );
    context.strokeStyle = this.#dot;

    for (let link = 0; link < geometry.linkFrom.length; link++) {
      const from = geometry.linkFrom[link] ?? 0;
      const to = geometry.linkTo[link] ?? 0;
      const isLit = from === selected || to === selected;
      context.globalAlpha =
        0.09 + ((projection.depth[from] ?? 0) + (projection.depth[to] ?? 0)) * 0.16;
      context.lineWidth = 1;

      if (isLit) {
        context.globalAlpha = 0.85;
        context.lineWidth = 2;
      }

      context.beginPath();
      context.moveTo(projection.x[from] ?? 0, projection.y[from] ?? 0);
      context.lineTo(projection.x[to] ?? 0, projection.y[to] ?? 0);
      context.stroke();
    }

    for (let position = 0; position < projection.size; position++) {
      const index = projection.order[position] ?? 0;
      const radius = projection.radius[index] ?? 0;

      if (geometry.essential[index] === 1) {
        this.#circle(index, radius + 4, this.#essential, 0.19);
        this.#circle(index, radius, this.#essential, 1);
        this.#circle(index, radius * 0.38, this.#essentialCore, 1);
      } else {
        this.#circle(index, radius, this.#dot, 0.26 + 0.74 * (projection.depth[index] ?? 0));
      }
    }

    if (selected !== -1) {
      const radius = projection.radius[selected] ?? 0;
      let ink = this.#dot;

      if (geometry.essential[selected] === 1) {
        ink = this.#essential;
      }

      this.#circle(selected, radius + 10, ink, 0.14);
      context.beginPath();
      context.arc(projection.x[selected] ?? 0, projection.y[selected] ?? 0, radius + 6, 0, TAU);
      context.globalAlpha = 1;
      context.lineWidth = 2.4;
      context.strokeStyle = ink;
      context.stroke();
      this.#circle(selected, radius, ink, 1);
    }

    context.globalAlpha = 1;
  };

  #circle(index: number, radius: number, ink: string, alpha: number) {
    const projection = this.#geometry.projection;
    const context = this.#context;
    context.beginPath();
    context.arc(projection.x[index] ?? 0, projection.y[index] ?? 0, radius, 0, TAU);
    context.globalAlpha = alpha;
    context.fillStyle = ink;
    context.fill();
  }
}

// The memory cloud on a canvas, its label for a screen reader. onTap: the tapped dot's fact id, or
// undefined for none; onGesture: on each spin or zoom
export function MemoryCloud({
  facts,
  links,
  selectedId,
  onTap,
  onGesture,
}: {
  facts: TFact[];
  links: TFactLink[];
  selectedId: TOption<number>;
  onTap: (id: TOption<number>) => void;
  onGesture: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // the latest handlers, which the view calls
  const [events] = useState<TCloudEvents>(() => ({ onTap, onGesture }));
  const [view, setView] = useState<TOption<CloudView>>(undefined);
  events.onTap = onTap;
  events.onGesture = onGesture;

  useEffect(() => {
    if (canvas.current === null) {
      return;
    }

    const created = new CloudView(canvas.current, {
      onTap: (id) => events.onTap(id),
      onGesture: () => events.onGesture(),
    });
    setView(created);

    return () => {
      created.destroy();
    };
  }, []);

  useEffect(() => {
    view?.setCloud(facts, links);
  }, [view, facts, links]);

  useEffect(() => {
    view?.select(selectedId);
  }, [view, facts, selectedId]);

  return (
    <canvas ref={canvas} class="memory-cloud" role="img" aria-label={strings.memories_cloud} />
  );
}
