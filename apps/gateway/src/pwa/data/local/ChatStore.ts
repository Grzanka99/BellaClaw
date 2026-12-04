import type { TOption } from "@bellaclaw/shared";

const DISMISSED_RESEARCH_KEY = "dismissedResearch";

// What the web app keeps of the Android app's ChatStore: the id of the research run whose Done pill
// was dismissed last, in localStorage. Nothing else of the research or the chats.
export class ChatStore {
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  get dismissedResearch(): TOption<string> {
    return this.#storage.getItem(DISMISSED_RESEARCH_KEY) ?? undefined;
  }

  dismissResearch(runId: string) {
    this.#storage.setItem(DISMISSED_RESEARCH_KEY, runId);
  }
}
