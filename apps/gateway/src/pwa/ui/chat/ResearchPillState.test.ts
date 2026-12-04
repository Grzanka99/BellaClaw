import { describe, expect, test } from "bun:test";
import type { TOption } from "@bellaclaw/shared";
import {
  EResearchState,
  EResearchStepState,
  type TResearchRun,
  type TResearchStep,
} from "../../model/Research";
import { researchPill, type TResearchPhase, WEB_FETCH, WEB_SEARCH } from "./ResearchPillState";

const START = 1_000_000;

function step(id: string, tool: string, detail: string, state: EResearchStepState): TResearchStep {
  let durationMs: TOption<number> = 1_000;

  if (state === EResearchStepState.Started) {
    durationMs = undefined;
  }

  return { id, tool, detail, result: undefined, state, startedAt: START, durationMs };
}

function run(
  state = EResearchState.Running,
  steps: TResearchStep[] = [],
  endedAt?: number,
): TResearchRun {
  return {
    id: "r1",
    topic: "EU AI Act fines",
    state,
    startedAt: START,
    endedAt,
    answerMessageId: "42",
    steps,
  };
}

function phaseOf(steps: TResearchStep[], isCancelling = false): TOption<TResearchPhase> {
  const pill = researchPill({
    run: run(EResearchState.Running, steps),
    isCancelling,
    isDismissed: false,
  });

  if (pill?.kind === "running") {
    return pill.phase;
  }

  return undefined;
}

describe("ResearchPillStateTest", () => {
  test("a run without steps is starting", () => {
    expect(phaseOf([])).toEqual({ kind: "starting" });
  });

  test("the running step names the phase", () => {
    const searched = step("s1", WEB_SEARCH, "fines", EResearchStepState.Completed);

    expect(
      phaseOf([searched, step("s2", WEB_SEARCH, "AI Act fines", EResearchStepState.Started)]),
    ).toEqual({ kind: "searching", query: "AI Act fines" });
    expect(
      phaseOf([searched, step("s2", WEB_FETCH, "euractiv.com", EResearchStepState.Started)]),
    ).toEqual({ kind: "reading", site: "euractiv.com" });
  });

  test("no tool running is writing", () => {
    const phase = phaseOf([
      step("s1", WEB_SEARCH, "fines", EResearchStepState.Completed),
      step("s2", WEB_FETCH, "euractiv.com", EResearchStepState.Failed),
    ]);

    expect(phase).toEqual({ kind: "writing" });
  });

  test("a cancelled run stops until it ends", () => {
    expect(phaseOf([step("s1", WEB_SEARCH, "fines", EResearchStepState.Started)], true)).toEqual({
      kind: "stopping",
    });
  });

  test("sources are pages read", () => {
    const steps = [
      step("s1", WEB_FETCH, "a.com", EResearchStepState.Completed),
      step("s2", WEB_FETCH, "b.com", EResearchStepState.Failed),
      step("s3", WEB_SEARCH, "fines", EResearchStepState.Completed),
      step("s4", WEB_FETCH, "c.com", EResearchStepState.Completed),
      step("s5", WEB_FETCH, "d.com", EResearchStepState.Started),
    ];

    const pill = researchPill({
      run: run(EResearchState.Running, steps),
      isCancelling: false,
      isDismissed: false,
    });

    expect(pill?.sources).toBe(2);
  });

  test("a completed run shows done until dismissed", () => {
    const completed = run(
      EResearchState.Completed,
      [step("s1", WEB_FETCH, "a.com", EResearchStepState.Completed)],
      START + 400_000,
    );

    expect(researchPill({ run: completed, isCancelling: false, isDismissed: false })).toEqual({
      kind: "done",
      runId: "r1",
      topic: "EU AI Act fines",
      seconds: 400,
      sources: 1,
      answerMessageId: "42",
    });
    expect(
      researchPill({ run: completed, isCancelling: false, isDismissed: true }),
    ).toBeUndefined();
  });

  test("a run ended any other way shows nothing", () => {
    for (const state of [
      EResearchState.CutShort,
      EResearchState.Failed,
      EResearchState.Cancelled,
      EResearchState.Interrupted,
    ]) {
      expect(
        researchPill({
          run: run(state, [], START + 10_000),
          isCancelling: false,
          isDismissed: false,
        }),
      ).toBeUndefined();
    }

    expect(
      researchPill({ run: undefined, isCancelling: false, isDismissed: false }),
    ).toBeUndefined();
  });
});
