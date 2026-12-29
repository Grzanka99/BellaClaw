// The memory cloud's maths, as the design draws it; Android's CloudProjection.kt is its twin.
// Lengths are CSS pixels.

const FOCAL = 3.9;
const FIT_WIDTH = 0.406;
const FIT_HEIGHT = 3.12;
const FIT_MARGIN = 40;
const CENTRE_LIFT = 12;
const ESSENTIAL_SCALE = 1.27;
const HIT_MIN = 19;
const HIT_SLACK = 5;
const MIN_ZOOM = 0.58;
const MAX_ZOOM = 2.4;
const YAW_PER_PX = 0.009;
const PITCH_PER_PX = 0.008;
const MAX_VELOCITY = 0.09;
const FRAME_MS = 1000 / 60;
const MIN_MOVE_MS = 4;
const COAST_DECAY = 0.94;
const COAST_STOP = 0.0005;
const COAST_WINDOW_MS = 90;
const DESIGN_COUNT = 60;
const MIN_DOT_SCALE = 0.5;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

// The view of the cloud: turned by yaw about the upright axis and tilted by pitch, both in
// radians, scaled by zoom. velocity is the yaw a coast adds per 60 Hz frame
export class CloudCamera {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  velocity = 0;
  #lastMoveAt = Number.NEGATIVE_INFINITY;

  // a one-finger drag by dx, dy px at timeMs: turns and tilts, and sets the speed a release coasts at
  drag(dx: number, dy: number, timeMs: number) {
    const turn = dx * YAW_PER_PX;
    this.yaw += turn;
    this.pitch -= dy * PITCH_PER_PX;
    const elapsed = Math.max(timeMs - this.#lastMoveAt, MIN_MOVE_MS);
    this.velocity = clamp((turn * FRAME_MS) / elapsed, -MAX_VELOCITY, MAX_VELOCITY);
    this.#lastMoveAt = timeMs;
  }

  // two fingers moved ratio times as far apart
  pinch(ratio: number) {
    this.zoom = clamp(this.zoom * ratio, MIN_ZOOM, MAX_ZOOM);
    this.velocity = 0;
  }

  // whether a release at timeMs coasts: the last drag was moving just before it
  canCoast(timeMs: number): boolean {
    return timeMs - this.#lastMoveAt < COAST_WINDOW_MS && this.velocity !== 0;
  }

  // advances a coast by elapsedMs; false once it has stopped
  coast(elapsedMs: number): boolean {
    const frames = elapsedMs / FRAME_MS;
    this.velocity *= COAST_DECAY ** frames;
    this.yaw += this.velocity * frames;

    if (Math.abs(this.velocity) <= COAST_STOP) {
      this.velocity = 0;
    }

    return this.velocity !== 0;
  }

  stop() {
    this.velocity = 0;
  }
}

// Where the cloud's size facts land for one camera, from the canvas's top left: x, y, the depth
// (0.05 far to 1 near) that fades and sizes them, and the dot's radius. order holds the facts'
// indices from the farthest to the nearest, the order they are drawn in. Filled by project and
// reused from frame to frame
export class CloudProjection {
  readonly size: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly depth: Float64Array;
  readonly radius: Float64Array;
  readonly order: Int32Array;

  constructor(size: number) {
    this.size = size;
    this.x = new Float64Array(size);
    this.y = new Float64Array(size);
    this.depth = new Float64Array(size);
    this.radius = new Float64Array(size);
    this.order = Int32Array.from({ length: size }, (_, index) => index);
  }
}

// How much smaller the dots are drawn for count facts: as designed up to the design's 60, then
// shrinking with the square root of the count, so the cloud's ink stays about the same, down to
// half size
export function dotScale(count: number): number {
  return Math.max(Math.sqrt(DESIGN_COUNT / Math.max(count, DESIGN_COUNT)), MIN_DOT_SCALE);
}

// Projects the facts at points (x, y, z of each, one after another; essential per fact) for camera
// onto a canvas width by height, into into: rotated, seen in perspective and scaled so the cloud
// fits
export function project(
  points: Float64Array,
  essential: Uint8Array,
  camera: CloudCamera,
  width: number,
  height: number,
  into: CloudProjection,
) {
  const unit = camera.zoom * Math.min(width * FIT_WIDTH, (height - FIT_MARGIN) / FIT_HEIGHT);
  const centreX = width / 2;
  const centreY = height / 2 - CENTRE_LIFT;
  const cosYaw = Math.cos(camera.yaw);
  const sinYaw = Math.sin(camera.yaw);
  const cosPitch = Math.cos(camera.pitch);
  const sinPitch = Math.sin(camera.pitch);
  const grow = Math.sqrt(camera.zoom) * dotScale(into.size);

  for (let index = 0; index < into.size; index++) {
    const px = points[index * 3] ?? 0;
    const py = points[index * 3 + 1] ?? 0;
    const pz = points[index * 3 + 2] ?? 0;
    const across = px * cosYaw + pz * sinYaw;
    const toward = pz * cosYaw - px * sinYaw;
    const near = toward * cosPitch + py * sinPitch;
    const perspective = FOCAL / (FOCAL - near);
    const depth = clamp(0.52 + near * 0.46, 0.05, 1);
    let scale = grow;

    if (essential[index] === 1) {
      scale *= ESSENTIAL_SCALE;
    }

    into.x[index] = centreX + unit * across * perspective;
    into.y[index] = centreY + unit * (py * cosPitch - toward * sinPitch) * perspective;
    into.depth[index] = depth;
    into.radius[index] = (3 + 5 * depth) * scale;
  }

  // insertion sort: the order barely changes from one frame to the next, so this is close to one pass
  const order = into.order;

  for (let sorted = 1; sorted < into.size; sorted++) {
    const moving = order[sorted] ?? 0;
    let slot = sorted;

    while (slot > 0 && (into.depth[order[slot - 1] ?? 0] ?? 0) > (into.depth[moving] ?? 0)) {
      order[slot] = order[slot - 1] ?? 0;
      slot--;
    }

    order[slot] = moving;
  }
}

// the index of the fact a tap at x, y picks: the nearest dot, the front one of a tie, if the tap
// is close enough; else -1
export function hitTest(projection: CloudProjection, x: number, y: number): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (let position = projection.size - 1; position >= 0; position--) {
    const index = projection.order[position] ?? 0;
    const distance = Math.hypot(x - (projection.x[index] ?? 0), y - (projection.y[index] ?? 0));

    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }

  if (bestDistance >= Math.max(HIT_MIN, (projection.radius[best] ?? 0) + HIT_SLACK)) {
    return -1;
  }

  return best;
}
