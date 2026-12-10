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

// run: the run last read; cancelling: the run Cancel was tapped on, until it ends or the cancel
// fails
type TResearchState = {
  generation: number;
  run: TOption<TResearchRun>;
  cancelling: TOption<string>;
};

// BellaClaw's chat's latest research run from the gateway, held in memory for the current session.
// It is read by bellaKey, the Bella conversation's key, once the conversation list names it, and
// again whenever refresh is called: the live stream's `check` and BellaClaw's `research` events;
// and, while a completed run has no answer yet, on a change of BellaClaw's conversation
// (refreshMissingAnswer). Reads and the cancel go one request at a time. A Done pill dismissed is
// remembered through chatStore, in this browser only
export class ResearchRepository {
  readonly #api: ApiClient;
  readonly #chatStore: ChatStore;
  readonly #bellaKey: TState<TOption<string>>;
  readonly #state = new MutableState<TResearchState>({
    generation: 0,
    run: undefined,
    cancelling: undefined,
  });
  // the run whose Done pill was dismissed last
  readonly #dismissed: MutableState<TOption<string>>;
  #requests: Promise<void> = Promise.resolve();

  readonly research: TState<TResearch>;

  constructor(
    api: ApiClient,
    sessionStore: SessionStore,
    chatStore: ChatStore,
    bellaKey: TState<TOption<string>>,
  ) {
    this.#api = api;
    this.#chatStore = chatStore;
    this.#bellaKey = bellaKey;
    this.#dismissed = new MutableState(chatStore.dismissedResearch);
    sessionStore.session.subscribe(() => {
      this.#state.update((current) => ({
        generation: current.generation + 1,
        run: undefined,
        cancelling: undefined,
      }));
    });
    let known = bellaKey.value;
    bellaKey.subscribe(() => {
      if (bellaKey.value === known) {
        return;
      }

      known = bellaKey.value;

      if (known !== undefined) {
        this.refresh();
      }
    });
    this.research = derived([this.#state, this.#dismissed], () => {
      const { run, cancelling } = this.#state.value;

      return {
        run,
        isCancelling:
          run !== undefined && run.id === cancelling && run.state === EResearchState.Running,
        isDismissed: run !== undefined && run.id === this.#dismissed.value,
      };
    });
  }

  // reads the run again
  refresh() {
    this.#requests = this.#requests.then(() => this.#read());
  }

  // reads the run again if it completed without its answer: the answer's row is written after the
  // run ends, and BellaClaw's conversation changes then. Checked after a read on its way, which may
  // bring the completion
  refreshMissingAnswer() {
    this.#requests = this.#requests.then(async () => {
      const run = this.#state.value.run;

      if (run?.state === EResearchState.Completed && run.answerMessageId === undefined) {
        await this.#read();
      }
    });
  }

  // asks the server to cancel the running run; a refusal or failure reads it again
  cancel() {
    const { run, generation } = this.#state.value;
    const key = this.#bellaKey.value;

    if (run === undefined || key === undefined) {
      return;
    }

    this.#state.update((current) => ({ ...current, cancelling: run.id }));
    this.#requests = this.#requests.then(async () => {
      const result = await this.#api.postSignedIn(
        `/api/conversations/${key}/research/cancel`,
        {},
        SResearchBody,
      );

      if (this.#state.value.generation !== generation) {
        return;
      }

      if (result.kind === "success") {
        this.#state.update((current) => ({ ...current, run: toRun(result.value) }));
        return;
      }

      this.#state.update((current) => ({ ...current, cancelling: undefined }));
      await this.#read();
    });
  }

  // hides the Done pill of the run runId
  dismiss(runId: string) {
    this.#chatStore.dismissResearch(runId);
    this.#dismissed.value = runId;
  }

  async #read() {
    const generation = this.#state.value.generation;
    const key = this.#bellaKey.value;

    if (key === undefined) {
      return;
    }

    const result = await this.#api.getSignedIn(`/api/conversations/${key}/research`, SResearchBody);

    if (result.kind !== "success" || this.#state.value.generation !== generation) {
      return;
    }

    this.#state.update((current) => ({ ...current, run: toRun(result.value) }));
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
