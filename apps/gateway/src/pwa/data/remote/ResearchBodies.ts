// Answer bodies of the gateway's research routes, checked as they arrive.
import { z } from "zod";
import { EResearchState, EResearchStepState } from "../../model/Research";

// startedAt: epoch ms; durationMs null while it runs
export const SResearchStepBody = z.object({
  stepId: z.string(),
  tool: z.string(),
  detail: z.string().default(""),
  result: z.string().nullish(),
  state: z.enum(EResearchStepState),
  startedAt: z.number(),
  durationMs: z.number().nullish(),
});

// startedAt, endedAt: epoch ms; endedAt null while it runs. Steps oldest first
export const SResearchRunBody = z.object({
  id: z.string(),
  topic: z.string(),
  state: z.enum(EResearchState),
  startedAt: z.number(),
  endedAt: z.number().nullish(),
  answerMessageId: z.string().nullish(),
  steps: z.array(SResearchStepBody).default([]),
});

// GET /api/conversations/{key}/research, and POST /api/conversations/{key}/research/cancel after
// the cancel: the latest run of the conversation, or null
export const SResearchBody = z.object({ run: SResearchRunBody.nullish() });

export type TResearchBody = z.infer<typeof SResearchBody>;
