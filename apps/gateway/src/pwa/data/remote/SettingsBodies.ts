// Request and answer bodies of the account's settings: /api/model, /api/models and
// /api/personality. Efforts,
// tiers and purposes stay the server's strings here; SettingsMapping maps them.
import { z } from "zod";

// effort is `default` for the model's own default; serviceTier is `default` for no tier
export const SPurposeBody = z.object({
  purpose: z.string(),
  model: z.string(),
  effort: z.string(),
  serviceTier: z.string(),
});

// the model list of GET /api/models has no supportsServiceTier
export const SAvailableModelBody = z.object({
  id: z.string(),
  name: z.string(),
  supportedEfforts: z.array(z.string()),
  supportsServiceTier: z.boolean().default(false),
});

// the answer of GET and PUT /api/model: availableModels are the models of the active provider
export const SModelStateBody = z.object({
  provider: z.string(),
  providers: z.array(z.string()),
  purposes: z.array(SPurposeBody),
  availableModels: z.array(SAvailableModelBody),
});

export type TModelStateBody = z.infer<typeof SModelStateBody>;

// the answer of GET /api/models: every provider a plain chat may use
export const SModelCatalogBody = z.object({
  providers: z.array(
    z.object({ id: z.string(), usable: z.boolean(), models: z.array(SAvailableModelBody) }),
  ),
});

export type TModelCatalogBody = z.infer<typeof SModelCatalogBody>;

// PUT /api/model; an undefined field is left out
export type TModelUpdateBody = {
  aiProvider?: string;
  aiModelPurpose?: string;
  aiModel?: string;
  aiReasoningEffort?: string;
  aiServiceTier?: string;
  resetAiModel?: boolean;
  resetAiReasoningEffort?: boolean;
};

// GET and PUT /api/personality, both ways
export const SPersonalityBody = z.object({
  bellaPersona: z.string(),
  plainChatsUseBellaPersona: z.boolean(),
  plainChatsPersona: z.string(),
});

export type TPersonalityBody = z.infer<typeof SPersonalityBody>;
