import type { TOption } from "@bellaclaw/shared";
import {
  EResearchState,
  EResearchStepState,
  type TResearch,
  type TResearchStep,
} from "../../model/Research";

export const WEB_SEARCH = "web-search";
export const WEB_FETCH = "web-fetch";

// What a running research does now: starting with no step yet; writing while no tool runs (the
// answer is being written); stopping once Cancel was tapped and the run has not ended yet
export type TResearchPhase =
  | { kind: "starting" }
  | { kind: "searching"; query: string }
  | { kind: "reading"; site: string }
  | { kind: "writing" }
  | { kind: "stopping" };

// What BellaClaw's research pill shows. running: a run in progress since startedAt (epoch ms), its
// phase, the web pages read (sources) and its steps, oldest first. done: a run that posted its
// answer answerMessageId after seconds, having read sources pages
export type TResearchPillState =
  | {
      kind: "running";
      runId: string;
      topic: string;
      phase: TResearchPhase;
      startedAt: number;
      sources: number;
      steps: TResearchStep[];
    }
  | {
      kind: "done";
      runId: string;
      topic: string;
      seconds: number;
      sources: number;
      answerMessageId: TOption<string>;
    };

// The pill of research: a running run, or a completed one not dismissed on this page. A run that
// ended any other way shows nothing; its message in the chat says how it ended
export function researchPill(research: TResearch): TOption<TResearchPillState> {
  const run = research.run;

  if (run === undefined) {
    return undefined;
  }

  const sources = run.steps.filter(
    (step) => step.tool === WEB_FETCH && step.state === EResearchStepState.Completed,
  ).length;

  if (run.state === EResearchState.Running) {
    const running = run.steps.findLast((step) => step.state === EResearchStepState.Started);
    let phase: TResearchPhase;

    if (research.isCancelling) {
      phase = { kind: "stopping" };
    } else if (run.steps.length === 0) {
      phase = { kind: "starting" };
    } else if (running === undefined) {
      phase = { kind: "writing" };
    } else if (running.tool === WEB_SEARCH) {
      phase = { kind: "searching", query: running.detail };
    } else {
      phase = { kind: "reading", site: running.detail };
    }

    return {
      kind: "running",
      runId: run.id,
      topic: run.topic,
      phase,
      startedAt: run.startedAt,
      sources,
      steps: run.steps,
    };
  }

  if (run.state !== EResearchState.Completed || research.isDismissed) {
    return undefined;
  }

  return {
    kind: "done",
    runId: run.id,
    topic: run.topic,
    seconds: Math.floor(((run.endedAt ?? run.startedAt) - run.startedAt) / 1000),
    sources,
    answerMessageId: run.answerMessageId,
  };
}
