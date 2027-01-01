import "../../ZodConfig";
import { z } from "zod";

const DISMISSED_RESEARCH_RUNS_KEY = "dismissedResearchRuns";

const SDismissedResearchRuns = z.record(z.string(), z.string());

// What the web app keeps of the Android app's ChatStore: per conversation key, the id of the
// research run whose Answer tile was dismissed last, in localStorage. Nothing else of the research or
// the chats.
export class ChatStore {
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  get dismissedResearchRuns(): ReadonlyMap<string, string> {
    const runs = SDismissedResearchRuns.safeParse(
      JSON.parse(this.#storage.getItem(DISMISSED_RESEARCH_RUNS_KEY) ?? "{}"),
    );

    if (!runs.success) {
      return new Map();
    }

    return new Map(Object.entries(runs.data));
  }

  // hides the Answer tile of the research run runId in the chat conversationKey
  dismissResearch(conversationKey: string, runId: string) {
    const runs = new Map(this.dismissedResearchRuns).set(conversationKey, runId);
    this.#storage.setItem(DISMISSED_RESEARCH_RUNS_KEY, JSON.stringify(Object.fromEntries(runs)));
  }
}
