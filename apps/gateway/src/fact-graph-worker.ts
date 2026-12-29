import { linkFacts, type TFactGraph, type TFactVectors } from "./fact-graph";
import { layoutFacts } from "./fact-layout";

addEventListener("message", (event: MessageEvent<TFactVectors>) => {
  const links = linkFacts(event.data);
  const graph: TFactGraph = { links, positions: layoutFacts(event.data.ids, links) };
  postMessage(graph);
});
