import { expect, test } from "bun:test";
import { buildFactGraph } from "./fact-graph";

test("links each fact to its three nearest neighbours within the cutoff, one link per pair", async () => {
  // a tight cluster along one direction, nearest first by the step from id 10, and one fact far
  // from all of them
  const cluster = [0, 0.1, 0.2, 0.3, 0.4].map((step, index) => ({
    id: 10 + index,
    text: `close ${index}`,
    createdAt: index,
    embedding: [1, step, 0],
  }));
  const far = { id: 3, text: "far", createdAt: 9, embedding: [0, 0, 2] };

  const graph = await buildFactGraph([...cluster, far]);

  expect(graph.nodes).toEqual([
    ...cluster.map((fact) => ({ id: fact.id, text: fact.text, createdAt: fact.createdAt })),
    { id: 3, text: "far", createdAt: 9 },
  ]);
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

test("an account without facts gets an empty graph", async () => {
  expect(await buildFactGraph([])).toEqual({ nodes: [], links: [] });
});
