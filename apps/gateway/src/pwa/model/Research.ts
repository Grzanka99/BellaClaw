import type { TOption } from "@bellaclaw/shared";

// Where a research run is; the server names each in lower case
export enum EResearchState {
  Running = "running",
  Completed = "completed",
  CutShort = "cut-short",
  Failed = "failed",
  Cancelled = "cancelled",
  Interrupted = "interrupted",
}

// Where a step of a research run is; the server names each in lower case
export enum EResearchStepState {
  Started = "started",
  Completed = "completed",
  Failed = "failed",
}

// A step of a research run: a tool call. result is what it found, once ended; durationMs is
// undefined while it runs. startedAt: epoch ms
export type TResearchStep = {
  id: string;
  tool: string;
  detail: string;
  result: TOption<string>;
  state: EResearchStepState;
  startedAt: number;
  durationMs: TOption<number>;
};

// A research run of BellaClaw's chat, its steps oldest first. answerMessageId is the answer's
// message once posted. startedAt, endedAt: epoch ms
export type TResearchRun = {
  id: string;
  topic: string;
  state: EResearchState;
  startedAt: number;
  endedAt: TOption<number>;
  answerMessageId: TOption<string>;
  steps: TResearchStep[];
};

// BellaClaw's chat's latest research run, undefined when there is none or before the first read.
// isCancelling from a tap on Cancel until the run ends; isDismissed once its Answer tile was
// dismissed in this browser
export type TResearch = {
  run: TOption<TResearchRun>;
  isCancelling: boolean;
  isDismissed: boolean;
};
