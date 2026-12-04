import { linkFacts, type TFactVectors } from "./fact-graph";

addEventListener("message", (event: MessageEvent<TFactVectors>) => {
  postMessage(linkFacts(event.data));
});
