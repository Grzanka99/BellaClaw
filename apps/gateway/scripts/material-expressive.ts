// Material 3 Expressive's shapes and springs for the PWA, as the Android app takes them from Compose
// Material 3 1.5.0: `MaterialShapes` and `MotionScheme.expressive()`. pwa-tokens.ts writes them to
// `pwa/ui/theme/shapes.css` and `pwa/ui/theme/motion.css`.

// A corner of a shape's polygon, in a unit box, with its rounding
type TVertex = { x: number; y: number; r: number };
type TPoint = [number, number];

const CENTRE = 0.5;
// points per clip-path polygon: the same count for every shape, so the browser morphs between any
// two with a plain clip-path transition
const POINTS = 120;
// the arc of a rounded corner, in segments
const ARC_STEPS = 24;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

// MaterialShapes' customPolygon: [points] repeated [reps] times around the centre, mirrored
// within each repetition when [mirror]
function custom(points: [number, number, number?][], reps: number, mirror = false): TVertex[] {
  const out: TVertex[] = [];

  if (!mirror) {
    for (let i = 0; i < reps; i++) {
      const angle = radians((i * 360) / reps);

      for (const [x, y, r = 0] of points) {
        const dx = x - CENTRE;
        const dy = y - CENTRE;
        out.push({
          x: CENTRE + dx * Math.cos(angle) - dy * Math.sin(angle),
          y: CENTRE + dx * Math.sin(angle) + dy * Math.cos(angle),
          r,
        });
      }
    }

    return out;
  }

  const angles = points.map(([x, y]) => Math.atan2(y - CENTRE, x - CENTRE));
  const distances = points.map(([x, y]) => Math.hypot(x - CENTRE, y - CENTRE));
  const first = angles[0] ?? 0;
  const sides = reps * 2;
  const section = (2 * Math.PI) / sides;

  for (let side = 0; side < sides; side++) {
    for (let index = 0; index < points.length; index++) {
      let i = index;

      if (side % 2 !== 0) {
        i = points.length - 1 - index;
      }

      if (i > 0 || side % 2 === 0) {
        const own = angles[i] ?? 0;
        let angle = section * side + own;

        if (side % 2 !== 0) {
          angle = section * side + section - own + 2 * first;
        }

        const distance = distances[i] ?? 0;
        out.push({
          x: CENTRE + Math.cos(angle) * distance,
          y: CENTRE + Math.sin(angle) * distance,
          r: points[i]?.[2] ?? 0,
        });
      }
    }
  }

  return out;
}

function star(count: number, inner: number, rounding: number, turn = 0): TVertex[] {
  return Array.from({ length: count * 2 }, (_, i) => {
    const angle = (Math.PI * i) / count + radians(turn);
    let distance = inner;

    if (i % 2 === 0) {
      distance = 1;
    }

    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, r: rounding };
  });
}

const turned = (vertices: TVertex[], degrees: number): TVertex[] =>
  vertices.map(({ x, y, r }) => ({
    x: x * Math.cos(radians(degrees)) - y * Math.sin(radians(degrees)),
    y: x * Math.sin(radians(degrees)) + y * Math.cos(radians(degrees)),
    r,
  }));

const ring = (roundings: number[]): TVertex[] =>
  roundings.map((r, i) => ({
    x: Math.cos((2 * Math.PI * i) / roundings.length),
    y: Math.sin((2 * Math.PI * i) / roundings.length),
    r,
  }));

// the polygon's outline with each corner rounded by an arc, its cut shared with its neighbours
// when the side is too short for both
function outline(vertices: TVertex[]): TPoint[] {
  const n = vertices.length;
  const at = (i: number) => vertices[(i + n) % n] ?? { x: 0, y: 0, r: 0 };
  const corners = vertices.map((corner, i) => {
    const before = at(i - 1);
    const after = at(i + 1);
    const toBefore = Math.hypot(before.x - corner.x, before.y - corner.y);
    const toAfter = Math.hypot(after.x - corner.x, after.y - corner.y);
    const d1: TPoint = [(before.x - corner.x) / toBefore, (before.y - corner.y) / toBefore];
    const d2: TPoint = [(after.x - corner.x) / toAfter, (after.y - corner.y) / toAfter];
    const cos = d1[0] * d2[0] + d1[1] * d2[1];
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    let cut = 0;

    if (sin > 1e-3) {
      cut = (corner.r * (cos + 1)) / sin;
    }

    return { corner, d1, d2, cos, sin, toAfter, cut };
  });
  const ratios = corners.map((k, i) =>
    Math.min(1, k.toAfter / Math.max(1e-9, k.cut + (corners[(i + 1) % n]?.cut ?? 0))),
  );
  const out: TPoint[] = [];

  corners.forEach((k, i) => {
    const cut = k.cut * Math.min(ratios[i] ?? 1, ratios[(i - 1 + n) % n] ?? 1);

    if (cut < 1e-4) {
      out.push([k.corner.x, k.corner.y]);
      return;
    }

    const radius = (cut * k.sin) / (k.cos + 1);
    const bisector = [k.d1[0] + k.d2[0], k.d1[1] + k.d2[1]] as const;
    const length = Math.hypot(bisector[0], bisector[1]);
    const toCentre = Math.hypot(radius, cut);
    const ox = k.corner.x + (bisector[0] / length) * toCentre;
    const oy = k.corner.y + (bisector[1] / length) * toCentre;
    const start = Math.atan2(k.corner.y + k.d1[1] * cut - oy, k.corner.x + k.d1[0] * cut - ox);
    let sweep =
      Math.atan2(k.corner.y + k.d2[1] * cut - oy, k.corner.x + k.d2[0] * cut - ox) - start;

    while (sweep > Math.PI) {
      sweep -= 2 * Math.PI;
    }

    while (sweep < -Math.PI) {
      sweep += 2 * Math.PI;
    }

    for (let step = 0; step <= ARC_STEPS; step++) {
      const angle = start + (sweep * step) / ARC_STEPS;
      out.push([ox + Math.cos(angle) * radius, oy + Math.sin(angle) * radius]);
    }
  });

  return out;
}

// the outline fitted into the unit box, sampled at even angles from the centre from the top, as a
// CSS polygon(), a point per line as Biome formats it
function sample(line: TPoint[]): string {
  const xs = line.map((point) => point[0]);
  const ys = line.map((point) => point[1]);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const size = Math.max(width, height);
  const ox = Math.min(...xs) - (size - width) / 2;
  const oy = Math.min(...ys) - (size - height) / 2;
  const unit = line.map(([x, y]): TPoint => [(x - ox) / size - 0.5, (y - oy) / size - 0.5]);
  const points: string[] = [];

  for (let i = 0; i < POINTS; i++) {
    const angle = (2 * Math.PI * i) / POINTS - Math.PI / 2 + 1e-5;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let best = 0;

    for (let j = 0; j < unit.length; j++) {
      const [x1, y1] = unit[j] ?? [0, 0];
      const [x2, y2] = unit[(j + 1) % unit.length] ?? [0, 0];
      const ex = x2 - x1;
      const ey = y2 - y1;
      const det = ex * dy - ey * dx;

      if (Math.abs(det) < 1e-12) {
        continue;
      }

      const t = (ex * y1 - ey * x1) / det;
      const s = (dx * y1 - dy * x1) / det;

      if (t > best && s >= -1e-6 && s <= 1 + 1e-6) {
        best = t;
      }
    }

    points.push(
      `${+((0.5 + dx * best) * 100).toFixed(1)}% ${+((0.5 + dy * best) * 100).toFixed(1)}%`,
    );
  }

  return `polygon(\n    ${points.join(",\n    ")}\n  )`;
}

// the shapes the app draws, by MaterialShapes' names in lower case: Bella's gem, one per bot icon
// (BotAvatar), and the circle a list's tick morphs from
const SHAPE_VERTICES: Record<string, TVertex[]> = {
  square: [
    { x: 0, y: 0, r: 0.3 },
    { x: 1, y: 0, r: 0.3 },
    { x: 1, y: 1, r: 0.3 },
    { x: 0, y: 1, r: 0.3 },
  ],
  gem: custom(
    [
      [0.499, 1.023, 0.241],
      [-0.005, 0.792, 0.208],
      [0.073, 0.258, 0.228],
      [0.433, 0, 0.491],
    ],
    1,
    true,
  ),
  slanted: custom(
    [
      [0.926, 0.97, 0.189],
      [-0.021, 0.967, 0.187],
    ],
    2,
  ),
  arch: turned(ring([1, 1, 0.2, 0.2]), -135),
  pentagon: custom(
    [
      [0.5, -0.009, 0.172],
      [1.03, 0.365, 0.164],
      [0.828, 0.97, 0.169],
    ],
    1,
    true,
  ),
  sunny: star(8, 0.8, 0.15),
  cookie4: custom(
    [
      [1.237, 1.236, 0.258],
      [0.5, 0.918, 0.233],
    ],
    4,
  ),
  cookie6: custom(
    [
      [0.723, 0.884, 0.394],
      [0.5, 1.099, 0.398],
    ],
    6,
  ),
  cookie9: star(9, 0.8, 0.5, -90),
  clover4: custom(
    [
      [0.5, 0.074],
      [0.725, -0.099, 0.476],
    ],
    4,
    true,
  ),
  softburst: custom(
    [
      [0.193, 0.277, 0.053],
      [0.176, 0.055, 0.053],
    ],
    10,
  ),
  flower: custom(
    [
      [0.37, 0.187],
      [0.416, 0.049, 0.381],
      [0.479, 0.001, 0.095],
    ],
    8,
    true,
  ),
  clamshell: custom(
    [
      [0.171, 0.841, 0.159],
      [-0.02, 0.5, 0.14],
      [0.17, 0.159, 0.159],
    ],
    2,
  ),
};

function circle(): string {
  return sample(
    Array.from({ length: 360 }, (_, i): TPoint => [Math.cos(radians(i)), Math.sin(radians(i))]),
  );
}

// each shape's name and its CSS polygon()
export function shapePolygons(): [string, string][] {
  return [
    ["circle", circle()],
    ...Object.entries(SHAPE_VERTICES).map(([name, vertices]): [string, string] => [
      name,
      sample(outline(vertices)),
    ]),
  ];
}

// A spring of mass 1 as a CSS linear() easing, a value per line as Biome formats it, and the time it
// takes to settle within 0.2 %
export function spring(damping: number, stiffness: number): { easing: string; ms: number } {
  const omega = Math.sqrt(stiffness);
  const at = (t: number) => {
    if (damping >= 1) {
      return 1 - Math.exp(-omega * t) * (1 + omega * t);
    }

    const damped = omega * Math.sqrt(1 - damping * damping);

    return (
      1 -
      Math.exp(-damping * omega * t) *
        (Math.cos(damped * t) + ((damping * omega) / damped) * Math.sin(damped * t))
    );
  };
  let end = 2;

  while (end > 0.05 && Math.abs(1 - at(end)) < 0.002) {
    end -= 0.005;
  }

  const steps = 32;
  const values = Array.from({ length: steps + 1 }, (_, i) => {
    if (i === steps) {
      return 1;
    }

    return +at((end * i) / steps).toFixed(3);
  });

  return {
    easing: `linear(\n      ${values.join(",\n      ")}\n    )`,
    ms: Math.round(end * 1000),
  };
}

// MotionScheme.expressive(): spatial springs for size, place and shape; effects springs, which never
// bounce, for colour and opacity
export const SPRINGS: { name: string; damping: number; stiffness: number }[] = [
  { name: "spatial-fast", damping: 0.6, stiffness: 800 },
  { name: "spatial-default", damping: 0.8, stiffness: 380 },
  { name: "spatial-slow", damping: 0.8, stiffness: 200 },
  { name: "effects-fast", damping: 1, stiffness: 3800 },
  { name: "effects-default", damping: 1, stiffness: 1600 },
  { name: "effects-slow", damping: 1, stiffness: 800 },
  // the design's push of a page that covers the screen, the drawer's: no bounce
  { name: "push", damping: 1, stiffness: 260 },
];
