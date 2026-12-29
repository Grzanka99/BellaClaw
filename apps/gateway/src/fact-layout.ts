import type { TFactLink } from "./api-types";

// the layout's own units, before the cloud is scaled into the unit ellipsoid: a link pulls its facts
// to LINK_LENGTH apart, and two facts closer than REPULSION_RADIUS push each other away
const LINK_LENGTH = 1;
const REPULSION_RADIUS = 2.5;
const SPRING = 0.4;
const REPULSION = 0.2;
// pulls every fact back towards its anchor, so the cloud keeps its place and one fact more or less
// moves the rest little
const ANCHOR = 0.1;
// how often each anchor moves to the mean of its own point and its linked neighbours' anchors
const SMOOTHING_ROUNDS = 10;
const ITERATIONS = 300;
// the farthest a fact moves in one iteration at the start; it shrinks to nothing by the end
const START_STEP = 0.1;
// the cloud's height over its width and depth
const STRETCH = 1.5;

// a number in [0, 1) from an integer alone
function hash(value: number): number {
  let mixed = value | 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  mixed ^= mixed >>> 16;

  return (mixed >>> 0) / 4_294_967_296;
}

function cellOf(value: number): number {
  return Math.floor(value / REPULSION_RADIUS) + 1024;
}

// a grid cell's key, one per cell within 1024 cells of the centre on each axis
function cellKey(x: number, y: number, z: number): number {
  return (x * 2048 + y) * 2048 + z;
}

// the key offsets of the 13 of a cell's 26 neighbours that come after it, so each pair of cells is
// visited once
const FORWARD_NEIGHBOURS = [-1, 0, 1]
  .flatMap((dx) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dz) => [dx, dy, dz])))
  .filter(([dx = 0, dy = 0, dz = 0]) => dx * 9 + dy * 3 + dz > 0)
  .map(([dx = 0, dy = 0, dz = 0]) => cellKey(dx, dy, dz));

// Places the facts in 3D: linked facts close together, all of them filling an upright ellipsoid
// evenly, no two on one spot. Each fact starts from a point its id draws, so the same facts always
// land in the same place and one more or one less moves the rest little. ids: ascending; the
// answer holds x, y, z per fact in their order, centred on the origin, every fact within
// x² + (y / STRETCH)² + z² < 1
export function layoutFacts(ids: number[], links: TFactLink[]): Float64Array {
  const count = ids.length;
  const positions = new Float64Array(count * 3);
  const anchors = new Float64Array(count * 3);
  const moves = new Float64Array(count * 3);
  const indexOf = new Map(ids.map((id, index) => [id, index]));
  // the seeds' width: room for every fact at a few LINK_LENGTH from its neighbours
  const spread = Math.cbrt(count) * LINK_LENGTH * 1.6;
  const seeds = new Float64Array(count * 3);

  // uniform in the ellipsoid
  for (const [index, id] of ids.entries()) {
    const radius = Math.cbrt(hash(id * 4)) * spread;
    const height = hash(id * 4 + 1) * 2 - 1;
    const angle = hash(id * 4 + 2) * 2 * Math.PI;
    const across = Math.sqrt(1 - height * height);
    seeds[index * 3] = radius * across * Math.cos(angle);
    seeds[index * 3 + 1] = radius * across * Math.sin(angle) * STRETCH;
    seeds[index * 3 + 2] = radius * height;
  }

  const pairs = links.map((link) => [indexOf.get(link.source) ?? 0, indexOf.get(link.target) ?? 0]);
  anchors.set(seeds);

  // a group's anchors gather, so its links need not fight them
  for (let round = 0; round < SMOOTHING_ROUNDS; round++) {
    const sums = seeds.slice();
    const weights = new Float64Array(count).fill(1);

    for (const [first = 0, second = 0] of pairs) {
      for (let axis = 0; axis < 3; axis++) {
        sums[first * 3 + axis] = (sums[first * 3 + axis] ?? 0) + (anchors[second * 3 + axis] ?? 0);
        sums[second * 3 + axis] = (sums[second * 3 + axis] ?? 0) + (anchors[first * 3 + axis] ?? 0);
      }

      weights[first] = (weights[first] ?? 0) + 1;
      weights[second] = (weights[second] ?? 0) + 1;
    }

    for (let index = 0; index < count * 3; index++) {
      anchors[index] = (sums[index] ?? 0) / (weights[Math.floor(index / 3)] ?? 1);
    }
  }

  positions.set(anchors);
  const grid = new Map<number, number[]>();

  // pushes two facts closer than REPULSION_RADIUS apart
  function repel(first: number, second: number) {
    let offsetX = (positions[first * 3] ?? 0) - (positions[second * 3] ?? 0);
    let offsetY = (positions[first * 3 + 1] ?? 0) - (positions[second * 3 + 1] ?? 0);
    let offsetZ = (positions[first * 3 + 2] ?? 0) - (positions[second * 3 + 2] ?? 0);
    const squared = offsetX * offsetX + offsetY * offsetY + offsetZ * offsetZ;

    if (squared >= REPULSION_RADIUS * REPULSION_RADIUS) {
      return;
    }

    let distance = Math.sqrt(squared);

    // two facts on one spot part along a direction drawn from their ids
    if (distance < 1e-6) {
      offsetX = hash(ids[first] ?? 0) - 0.5;
      offsetY = hash(ids[second] ?? 0) - 0.5;
      offsetZ = 0.5;
      distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY + offsetZ * offsetZ);
    }

    const push = (REPULSION * (REPULSION_RADIUS - distance)) / distance;
    moves[first * 3] = (moves[first * 3] ?? 0) + offsetX * push;
    moves[first * 3 + 1] = (moves[first * 3 + 1] ?? 0) + offsetY * push;
    moves[first * 3 + 2] = (moves[first * 3 + 2] ?? 0) + offsetZ * push;
    moves[second * 3] = (moves[second * 3] ?? 0) - offsetX * push;
    moves[second * 3 + 1] = (moves[second * 3 + 1] ?? 0) - offsetY * push;
    moves[second * 3 + 2] = (moves[second * 3 + 2] ?? 0) - offsetZ * push;
  }

  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    moves.fill(0);
    grid.clear();

    for (let index = 0; index < count; index++) {
      const key = cellKey(
        cellOf(positions[index * 3] ?? 0),
        cellOf(positions[index * 3 + 1] ?? 0),
        cellOf(positions[index * 3 + 2] ?? 0),
      );
      const cell = grid.get(key);

      if (cell === undefined) {
        grid.set(key, [index]);
      } else {
        cell.push(index);
      }
    }

    // each pair once: within a cell, then with the 13 cells after it
    for (const [key, cell] of grid) {
      for (let first = 0; first < cell.length; first++) {
        for (let second = first + 1; second < cell.length; second++) {
          repel(cell[first] ?? 0, cell[second] ?? 0);
        }
      }

      for (const offset of FORWARD_NEIGHBOURS) {
        const neighbour = grid.get(key + offset);

        if (neighbour === undefined) {
          continue;
        }

        for (const first of cell) {
          for (const second of neighbour) {
            repel(first, second);
          }
        }
      }
    }

    for (const [first = 0, second = 0] of pairs) {
      const offsetX = (positions[second * 3] ?? 0) - (positions[first * 3] ?? 0);
      const offsetY = (positions[second * 3 + 1] ?? 0) - (positions[first * 3 + 1] ?? 0);
      const offsetZ = (positions[second * 3 + 2] ?? 0) - (positions[first * 3 + 2] ?? 0);
      const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY + offsetZ * offsetZ);

      if (distance < 1e-6) {
        continue;
      }

      const pull = (SPRING * (distance - LINK_LENGTH)) / distance;
      moves[first * 3] = (moves[first * 3] ?? 0) + offsetX * pull;
      moves[first * 3 + 1] = (moves[first * 3 + 1] ?? 0) + offsetY * pull;
      moves[first * 3 + 2] = (moves[first * 3 + 2] ?? 0) + offsetZ * pull;
      moves[second * 3] = (moves[second * 3] ?? 0) - offsetX * pull;
      moves[second * 3 + 1] = (moves[second * 3 + 1] ?? 0) - offsetY * pull;
      moves[second * 3 + 2] = (moves[second * 3 + 2] ?? 0) - offsetZ * pull;
    }

    const step = START_STEP * (1 - iteration / ITERATIONS);

    for (let index = 0; index < count * 3; index += 3) {
      const moveX =
        (moves[index] ?? 0) + ANCHOR * ((anchors[index] ?? 0) - (positions[index] ?? 0));
      const moveY =
        (moves[index + 1] ?? 0) +
        ANCHOR * ((anchors[index + 1] ?? 0) - (positions[index + 1] ?? 0));
      const moveZ =
        (moves[index + 2] ?? 0) +
        ANCHOR * ((anchors[index + 2] ?? 0) - (positions[index + 2] ?? 0));
      const length = Math.sqrt(moveX * moveX + moveY * moveY + moveZ * moveZ);
      const scale = Math.min(1, step / Math.max(length, 1e-9));
      positions[index] = (positions[index] ?? 0) + moveX * scale;
      positions[index + 1] = (positions[index + 1] ?? 0) + moveY * scale;
      positions[index + 2] = (positions[index + 2] ?? 0) + moveZ * scale;
    }
  }

  spreadEvenly(positions, count);

  return positions;
}

// Centres the facts and moves the k-th of n outwards along its direction to the ellipsoid radius
// cbrt((k + 0.5) / n), so they fill the unit ellipsoid evenly to its edge whatever the forces left
function spreadEvenly(positions: Float64Array, count: number): void {
  const centre = [0, 0, 0];

  for (const [index, value] of positions.entries()) {
    centre[index % 3] = (centre[index % 3] ?? 0) + value / count;
  }

  for (const [index, value] of positions.entries()) {
    positions[index] = value - (centre[index % 3] ?? 0);
  }

  const radii = Array.from({ length: count }, (_, index) =>
    Math.hypot(
      positions[index * 3] ?? 0,
      (positions[index * 3 + 1] ?? 0) / STRETCH,
      positions[index * 3 + 2] ?? 0,
    ),
  );
  const outwards = radii
    .map((_, index) => index)
    .sort((first, second) => (radii[first] ?? 0) - (radii[second] ?? 0));

  for (const [rank, index] of outwards.entries()) {
    const current = radii[index] ?? 0;

    // a single fact sits at the origin
    if (current === 0) {
      continue;
    }

    const scale = Math.cbrt((rank + 0.5) / count) / current;

    for (let axis = 0; axis < 3; axis++) {
      positions[index * 3 + axis] = (positions[index * 3 + axis] ?? 0) * scale;
    }
  }
}
