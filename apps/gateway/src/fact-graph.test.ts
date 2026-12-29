import { expect, test } from "bun:test";
import type { TFactNode } from "./api-types";
import { buildFactGraph } from "./fact-graph";

test("links each fact to its three nearest neighbours within the cutoff, one link per pair", async () => {
  // a tight cluster along one direction, nearest first by the step from id 10, and one fact far
  // from all of them
  const cluster = [0, 0.1, 0.2, 0.3, 0.4].map((step, index) => ({
    id: 10 + index,
    text: `close ${index}`,
    createdAt: index,
    essential: index === 0,
    embedding: [1, step, 0],
  }));
  const far = { id: 3, text: "far", createdAt: 9, essential: false, embedding: [0, 0, 2] };

  const graph = await buildFactGraph([...cluster, far]);

  expect(graph.nodes).toEqual(
    [...cluster, far].map(({ id, text, createdAt, essential }) => ({
      id,
      text,
      createdAt,
      essential,
      x: expect.any(Number),
      y: expect.any(Number),
      z: expect.any(Number),
    })),
  );
  // every cluster pair but 10:14, the farthest of each other's four
  expect(graph.links).toEqual([
    { source: 10, target: 11 },
    { source: 10, target: 12 },
    { source: 10, target: 13 },
    { source: 11, target: 12 },
    { source: 11, target: 13 },
    { source: 12, target: 13 },
    { source: 12, target: 14 },
    { source: 13, target: 14 },
    { source: 11, target: 14 },
  ]);
});

test("fills an upright ellipsoid evenly to its edge, linked facts near each other, the same places every time", async () => {
  // five topics of eight facts, each topic along its own axis, and six facts on topics of their own
  const facts = Array.from({ length: 46 }, (_, index) => {
    const embedding = new Array<number>(32).fill(0);

    if (index < 40) {
      embedding[index % 5] = 1;
      embedding[10 + (index % 7)] = 0.3;
    } else {
      embedding[20 + index - 40] = 1;
    }

    return {
      id: 100 + index * 7,
      text: `fact ${index}`,
      createdAt: index,
      essential: false,
      embedding,
    };
  });

  const graph = await buildFactGraph(facts);

  expect(await buildFactGraph(facts)).toEqual(graph);
  const distance = (first: TFactNode, second: TFactNode) =>
    Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
  // within x² + (y / 1.5)² + z² < 1, filled evenly: a share of the facts inside the ellipsoid of
  // that share of the volume, whatever the lone facts do
  const radii = graph.nodes
    .map((node) => Math.hypot(node.x, node.y / 1.5, node.z))
    .sort((first, second) => first - second);
  expect(radii.every((radius) => radius < 1)).toBe(true);
  expect(radii.at(-1)).toBeGreaterThan(0.95);
  for (const share of [0.25, 0.5, 0.75]) {
    expect(radii[Math.floor(share * radii.length)]).toBeCloseTo(Math.cbrt(share), 1);
  }

  const linked = new Set(graph.links.map((link) => `${link.source}:${link.target}`));
  const linkedDistances: number[] = [];
  const unlinkedDistances: number[] = [];

  for (const [index, first] of graph.nodes.entries()) {
    for (const second of graph.nodes.slice(index + 1)) {
      if (linked.has(`${first.id}:${second.id}`)) {
        linkedDistances.push(distance(first, second));
      } else {
        unlinkedDistances.push(distance(first, second));
      }
    }
  }

  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  expect(mean(linkedDistances)).toBeLessThan(mean(unlinkedDistances) / 2);
});

test("an account without facts gets an empty graph", async () => {
  expect(await buildFactGraph([])).toEqual({ nodes: [], links: [] });
});
