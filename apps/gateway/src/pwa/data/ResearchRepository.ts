import type { TOption } from "@bellaclaw/shared";
import {
  EResearchState,
  type TResearch,
  type TResearchRun,
  type TResearchStep,
} from "../model/Research";
import type { ChatStore } from "./local/ChatStore";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import { SResearchBody, type TResearchBody } from "./remote/ResearchBodies";
import { derived, MutableState, type TState } from "./State";

// runs: each chat's run last read, by conversation key; cancelling: the runs Cancel was tapped on,
// until they end or the cancel fails
type TResearchState = {
  generation: number;
  runs: ReadonlyMap<string, TOption<TResearchRun>>;
  cancelling: ReadonlySet<string>;
};

// The latest research run of each chat with research, BellaClaw's and each bot's, from the
// gateway, by conversation key, held in memory for the current session. A chat's run is read once
// researchKeys names its key, and again whenever refresh is called: the live stream's `check` and
// its chat's `research` events; and, while a completed run has no answer yet, on a change of its
// conversation (refreshMissingAnswer). Reads and cancels go one request at a time. A Answer tile
// dismissed is remembered through chatStore, in this browser only
export class ResearchRepository {
  readonly #api: ApiClient;
  readonly #chatStore: ChatStore;
  readonly #state = new MutableState<TResearchState>({
    generation: 0,
    runs: new Map(),
    cancelling: new Set(),
  });
  // per conversation key, the run whose Answer tile was dismissed last
  readonly #dismissed: MutableState<ReadonlyMap<string, string>>;
  #requests: Promise<void> = Promise.resolve();

  constructor(
    api: ApiClient,
    sessionStore: SessionStore,
    chatStore: ChatStore,
    researchKeys: TState<ReadonlySet<string>>,
  ) {
    this.#api = api;
    this.#chatStore = chatStore;
    this.#dismissed = new MutableState(chatStore.dismissedResearchRuns);
    sessionStore.session.subscribe(() => {
      this.#state.update((current) => ({
        generation: current.generation + 1,
        runs: new Map(),
        cancelling: new Set(),
      }));
    });
    let known = researchKeys.value;
    researchKeys.subscribe(() => {
      const keys = researchKeys.value;

      if (keys === known) {
        return;
      }

      for (const key of keys) {
        if (!known.has(key)) {
          this.refresh(key);
        }
      }

      known = keys;
    });
  }

  // The research of the chat conversationKey names; none while it is undefined, as for a chat
  // whose key the list has not named yet
  research(conversationKey: TState<TOption<string>>): TState<TResearch> {
    return derived([conversationKey, this.#state, this.#dismissed], () => {
      const key = conversationKey.value;
      let run: TOption<TResearchRun>;

      if (key !== undefined) {
        run = this.#state.value.runs.get(key);
      }

      return {
        run,
        isCancelling:
          run !== undefined &&
          this.#state.value.cancelling.has(run.id) &&
          run.state === EResearchState.Running,
        isDismissed:
          run !== undefined && key !== undefined && run.id === this.#dismissed.value.get(key),
      };
    });
  }

  // reads the run of conversationKey again
  refresh(conversationKey: string) {
    this.#requests = this.#requests.then(() => this.#read(conversationKey));
  }

  // reads the run of conversationKey again if it completed without its answer: the answer's row is
  // written after the run ends, and its conversation changes then. Checked after a read on its way,
  // which may bring the completion
  refreshMissingAnswer(conversationKey: string) {
    this.#requests = this.#requests.then(async () => {
      const run = this.#state.value.runs.get(conversationKey);

      if (run?.state === EResearchState.Completed && run.answerMessageId === undefined) {
        await this.#read(conversationKey);
      }
    });
  }

  // asks the server to cancel the running run of conversationKey; a refusal or failure reads it
  // again
  cancel(conversationKey: string) {
    const { runs, generation } = this.#state.value;
    const run = runs.get(conversationKey);

    if (run === undefined) {
      return;
    }

    this.#state.update((current) => ({
      ...current,
      cancelling: new Set(current.cancelling).add(run.id),
    }));
    this.#requests = this.#requests.then(async () => {
      const result = await this.#api.postSignedIn(
        `/api/conversations/${conversationKey}/research/cancel`,
        {},
        SResearchBody,
      );

      if (this.#state.value.generation !== generation) {
        return;
      }

      if (result.kind === "success") {
        this.#setRun(conversationKey, toRun(result.value));
        return;
      }

      this.#state.update((current) => {
        const cancelling = new Set(current.cancelling);
        cancelling.delete(run.id);

        return { ...current, cancelling };
      });
      await this.#read(conversationKey);
    });
  }

  // hides the Answer tile of the run runId in the chat conversationKey
  dismiss(conversationKey: string, runId: string) {
    this.#chatStore.dismissResearch(conversationKey, runId);
    this.#dismissed.value = new Map(this.#dismissed.value).set(conversationKey, runId);
  }

  async #read(conversationKey: string) {
    const generation = this.#state.value.generation;
    const result = await this.#api.getSignedIn(
      `/api/conversations/${conversationKey}/research`,
      SResearchBody,
    );

    if (result.kind !== "success" || this.#state.value.generation !== generation) {
      return;
    }

    this.#setRun(conversationKey, toRun(result.value));
  }

  #setRun(conversationKey: string, run: TOption<TResearchRun>) {
    this.#state.update((current) => ({
      ...current,
      runs: new Map(current.runs).set(conversationKey, run),
    }));
  }
}

function toRun(body: TResearchBody): TOption<TResearchRun> {
  const run = body.run;

  if (run === null || run === undefined) {
    return undefined;
  }

  return {
    id: run.id,
    topic: run.topic,
    state: run.state,
    startedAt: run.startedAt,
    endedAt: run.endedAt ?? undefined,
    answerMessageId: run.answerMessageId ?? undefined,
    steps: run.steps.map(
      (step): TResearchStep => ({
        id: step.stepId,
        tool: step.tool,
        detail: step.detail,
        result: step.result ?? undefined,
        state: step.state,
        startedAt: step.startedAt,
        durationMs: step.durationMs ?? undefined,
      }),
    ),
  };
}
