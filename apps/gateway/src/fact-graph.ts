import type { TFactLink, TFactsResponse } from "./api-types";

// NOTE: MAX_FACT_COSINE_DISTANCE of apps/assistant/src/services/memory/index.ts, the cutoff of the
// assistant's memory search
const MAX_FACT_COSINE_DISTANCE = 0.31;
const MAX_NEIGHBOURS = 3;

// createdAt: epoch ms; essential: the assistant keeps it in mind in every turn
export type TFact = {
  id: number;
  text: string;
  createdAt: number;
  essential: boolean;
  embedding: number[];
};

// the facts' embeddings, one after another, each `dimensions` long
export type TFactVectors = { ids: number[]; vectors: Float64Array; dimensions: number };

// positions: x, y, z per fact, in the order of its ids
export type TFactGraph = { links: TFactLink[]; positions: Float64Array };

type TNeighbour = { id: number; distance: number };

// keeps the nearest MAX_NEIGHBOURS, closest first; an equal distance goes after the ones it ties
function addNeighbour(nearest: TNeighbour[], candidate: TNeighbour): void {
  let index = nearest.length;

  while (index > 0 && (nearest[index - 1]?.distance ?? 0) > candidate.distance) {
    index--;
  }

  if (index < MAX_NEIGHBOURS) {
    nearest.splice(index, 0, candidate);
    nearest.length = Math.min(nearest.length, MAX_NEIGHBOURS);
  }
}

// Links every fact to its nearest neighbours within the cutoff. Links are undirected, one per pair.
export function linkFacts({ ids, vectors, dimensions }: TFactVectors): TFactLink[] {
  for (let start = 0; start < vectors.length; start += dimensions) {
    const vector = vectors.subarray(start, start + dimensions);
    const length = Math.hypot(...vector);

    for (let index = 0; index < dimensions; index++) {
      vector[index] = (vector[index] ?? 0) / length;
    }
  }

  const nearest = ids.map((): TNeighbour[] => []);

  for (let first = 0; first < ids.length; first++) {
    const firstVector = vectors.subarray(first * dimensions, (first + 1) * dimensions);

    for (let second = first + 1; second < ids.length; second++) {
      const secondVector = vectors.subarray(second * dimensions, (second + 1) * dimensions);
      let dot = 0;

      for (let index = 0; index < dimensions; index++) {
        dot += (firstVector[index] ?? 0) * (secondVector[index] ?? 0);
      }

      const distance = 1 - dot;

      if (distance <= MAX_FACT_COSINE_DISTANCE) {
        addNeighbour(nearest[first] ?? [], { id: ids[second] ?? 0, distance });
        addNeighbour(nearest[second] ?? [], { id: ids[first] ?? 0, distance });
      }
    }
  }

  const links = new Map<string, TFactLink>();

  for (const [index, id] of ids.entries()) {
    for (const neighbour of nearest[index] ?? []) {
      const source = Math.min(id, neighbour.id);
      const target = Math.max(id, neighbour.id);
      links.set(`${source}:${target}`, { source, target });
    }
  }

  return [...links.values()];
}

// NOTE: the links and the layout take seconds for thousands of facts, so they are computed off the
// gateway's event loop, in a worker of their own. facts: by id, as listFacts reads them
export async function buildFactGraph(facts: TFact[]): Promise<TFactsResponse> {
  const dimensions = facts[0]?.embedding.length ?? 0;
  const vectors = new Float64Array(facts.length * dimensions);

  for (const [index, fact] of facts.entries()) {
    vectors.set(fact.embedding, index * dimensions);
  }

  const worker = new Worker(new URL("./fact-graph-worker.ts", import.meta.url));
  const { links, positions } = await new Promise<TFactGraph>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<TFactGraph>) => resolve(event.data);
    worker.onerror = (event) => reject(event.error);
    const message: TFactVectors = { ids: facts.map((fact) => fact.id), vectors, dimensions };
    worker.postMessage(message, [vectors.buffer]);
  }).finally(() => worker.terminate());

  return {
    nodes: facts.map((fact, index) => ({
      id: fact.id,
      text: fact.text,
      createdAt: fact.createdAt,
      essential: fact.essential,
      x: positions[index * 3] ?? 0,
      y: positions[index * 3 + 1] ?? 0,
      z: positions[index * 3 + 2] ?? 0,
    })),
    links,
  };
}
