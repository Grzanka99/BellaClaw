import { logger, type TOption } from "@bellaclaw/shared";
import {
  type Api,
  createModels,
  getSupportedThinkingLevels,
  type Model,
  type ModelThinkingLevel,
  type Provider,
} from "@earendil-works/pi-ai";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import type { TAiModelPreference, TAiModelPreferences, TAiServiceTier } from "../model-preferences";
import { getAiModelPreference } from "../model-preferences";
import { EAiProvider, EModelPurpose } from "../types";
import { anthropicProvider, describeAnthropicError, getAnthropicApiKey } from "./anthropic";
import { FileCredentialStore } from "./file-credential-store";
import { ollamaProvider } from "./ollama";
import { opencodeGoProvider } from "./opencode-go";

type TAiModelPurposeRegistration = {
  model: string;
  effort?: ModelThinkingLevel;
};

type TAiModelRuntimeConfig = {
  model: string;
  effort: ModelThinkingLevel | "default";
  serviceTier: TAiServiceTier | "default";
};

type TAiProviderRegistration = {
  createProvider: () => Provider;
  modelByPurpose: Record<EModelPurpose, TAiModelPurposeRegistration>;
  getApiKey: () => TOption<string>;
};

const AI_PROVIDER_REGISTRY: Record<EAiProvider, TAiProviderRegistration> = {
  [EAiProvider.OpenaiCodex]: {
    createProvider: openaiCodexProvider,
    modelByPurpose: {
      [EModelPurpose.Utility]: { model: "gpt-6.1-terra", effort: "medium" },
      [EModelPurpose.Main]: { model: "gpt-6.1-terra", effort: "medium" },
      [EModelPurpose.Specialist]: { model: "gpt-6.1-terra", effort: "medium" },
      [EModelPurpose.SpecialistAccurate]: { model: "gpt-6.1-terra", effort: "medium" },
      [EModelPurpose.ScheduledTask]: { model: "gpt-6.1-terra", effort: "medium" },
    },
    getApiKey: () => undefined,
  },
  [EAiProvider.Openrouter]: {
    createProvider: openrouterProvider,
    modelByPurpose: {
      [EModelPurpose.Utility]: { model: "openai/gpt-5.4-nano", effort: "medium" },
      [EModelPurpose.Main]: {
        model: "google/gemini-3.1-pro-preview",
        effort: "medium",
      },
      [EModelPurpose.Specialist]: {
        model: "google/gemini-3-flash-preview",
        effort: "high",
      },
      [EModelPurpose.SpecialistAccurate]: {
        model: "google/gemini-3.1-pro-preview",
        effort: "medium",
      },
      [EModelPurpose.ScheduledTask]: {
        model: "google/gemini-3.1-pro-preview",
        effort: "medium",
      },
    },
    getApiKey: () => {
      const apiKey = Bun.env.OPENROUTER_API_KEY;

      if (apiKey === undefined || apiKey.trim().length === 0) {
        throw new Error("Missing required environment variable OPENROUTER_API_KEY");
      }

      return apiKey;
    },
  },
  [EAiProvider.Ollama]: {
    createProvider: ollamaProvider,
    modelByPurpose: {
      [EModelPurpose.Utility]: { model: "nemotron-3-super:cloud" },
      [EModelPurpose.Main]: { model: "minimax-m2.7:cloud" },
      [EModelPurpose.Specialist]: { model: "minimax-m2.7:cloud" },
      [EModelPurpose.SpecialistAccurate]: { model: "minimax-m2.7:cloud" },
      [EModelPurpose.ScheduledTask]: { model: "minimax-m2.7:cloud" },
    },
    getApiKey: () => undefined,
  },
  [EAiProvider.OpencodeGo]: {
    createProvider: () =>
      opencodeGoProvider(
        Object.values(AI_PROVIDER_REGISTRY[EAiProvider.OpencodeGo].modelByPurpose).map(
          (registration) => registration.model,
        ),
      ),
    modelByPurpose: {
      [EModelPurpose.Utility]: { model: "deepseek-v4-pro" },
      [EModelPurpose.Main]: { model: "grok-4.7", effort: "high" },
      [EModelPurpose.Specialist]: { model: "deepseek-v4-pro", effort: "high" },
      [EModelPurpose.SpecialistAccurate]: {
        model: "grok-4.7",
        effort: "medium",
      },
      [EModelPurpose.ScheduledTask]: { model: "deepseek-v4-pro", effort: "high" },
    },
    getApiKey: () => undefined,
  },
  [EAiProvider.Anthropic]: {
    createProvider: anthropicProvider,
    modelByPurpose: {
      [EModelPurpose.Utility]: { model: "claude-haiku-5-5", effort: "low" },
      [EModelPurpose.Main]: { model: "claude-sonnet-5-6", effort: "medium" },
      [EModelPurpose.Specialist]: { model: "claude-haiku-5-5", effort: "medium" },
      [EModelPurpose.SpecialistAccurate]: { model: "claude-sonnet-5-6", effort: "high" },
      [EModelPurpose.ScheduledTask]: { model: "claude-haiku-5-5", effort: "medium" },
    },
    getApiKey: getAnthropicApiKey,
  },
};

export const aiCredentials = new FileCredentialStore();
export const aiModels = createModels({ credentials: aiCredentials });
let opencodeRefresh: TOption<{ force: boolean; promise: Promise<void> }>;

export async function refreshAiModels(
  provider: EAiProvider,
  force = false,
  signal?: AbortSignal,
): Promise<void> {
  if (provider !== EAiProvider.OpencodeGo || signal?.aborted) {
    return;
  }
  // The refresh is shared, so a cancelled caller stops waiting without cancelling it.
  const cancelled = Promise.withResolvers<void>();
  const cancel = () => cancelled.resolve();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    // A non-forced refresh may skip the network, so a forced caller runs its own afterwards.
    if (force && opencodeRefresh !== undefined && !opencodeRefresh.force) {
      await Promise.race([opencodeRefresh.promise, cancelled.promise]);
      if (signal?.aborted) {
        return;
      }
    }
    if (opencodeRefresh === undefined) {
      const promise = (async () => {
        try {
          const result = await aiModels.refresh({
            providers: [provider],
            force,
            signal: AbortSignal.timeout(10_000),
          });
          if (result.errors.size > 0 || result.aborted) {
            logger.warning("OpenCode Go catalog refresh failed; keeping the last known models");
          }
        } finally {
          opencodeRefresh = undefined;
        }
      })();
      opencodeRefresh = { force, promise };
    }
    await Promise.race([opencodeRefresh.promise, cancelled.promise]);
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

for (const providerId of Object.values(EAiProvider)) {
  const registration = AI_PROVIDER_REGISTRY[providerId];
  aiModels.setProvider(registration.createProvider());

  for (const purpose of Object.values(EModelPurpose)) {
    const modelId = registration.modelByPurpose[purpose].model;
    const model = aiModels.getModel(providerId, modelId);

    if (model === undefined) {
      throw new Error(
        `AI registry model not found: provider=${providerId}, purpose=${purpose}, model=${modelId}`,
      );
    }

    const effort = registration.modelByPurpose[purpose].effort;

    if (effort !== undefined && !getSupportedThinkingLevels(model).includes(effort)) {
      throw new Error(
        `AI registry effort not supported: provider=${providerId}, purpose=${purpose}, model=${modelId}, effort=${effort}`,
      );
    }
  }
}

export function supportsAiServiceTier(model: Model<Api>): boolean {
  return model.api === "openai-responses" || model.api === "openai-codex-responses";
}

export enum EAiModelChoiceProblem {
  ModelUnavailable = "model_unavailable",
  EffortUnsupported = "effort_unsupported",
}

// a model choice as given, without fallbacks: the provider's catalog lists the model, after one
// forced refresh when it is missing, and the model supports the effort. Answers the problem, else
// the model config the choice runs on, as Main resolves it for that preference
export async function checkAiModelChoice(
  provider: EAiProvider,
  modelId: string,
  effort: ModelThinkingLevel,
): Promise<EAiModelChoiceProblem | ReturnType<typeof getAiModelConfig>> {
  await refreshAiModels(provider, aiModels.getModel(provider, modelId) === undefined);
  const model = aiModels.getModel(provider, modelId);

  if (model === undefined) {
    return EAiModelChoiceProblem.ModelUnavailable;
  }

  if (!getSupportedThinkingLevels(model).includes(effort)) {
    return EAiModelChoiceProblem.EffortUnsupported;
  }

  return getAiModelConfig(provider, EModelPurpose.Main, { model: modelId, effort });
}

export function getAiModelConfig(
  provider: EAiProvider,
  purpose: EModelPurpose,
  preference?: TAiModelPreference,
) {
  const registration = AI_PROVIDER_REGISTRY[provider].modelByPurpose[purpose];
  let modelId = registration.model;
  let effort = registration.effort;
  let serviceTier: TOption<TAiServiceTier>;

  if (preference !== undefined) {
    const selectedModel = aiModels.getModel(provider, preference.model);

    if (selectedModel !== undefined) {
      modelId = preference.model;

      if (supportsAiServiceTier(selectedModel)) {
        serviceTier = preference.serviceTier;
      }

      if (preference.effort !== undefined) {
        effort = preference.effort;
      } else if (preference.model !== registration.model) {
        effort = undefined;
      }

      if (effort !== undefined && !getSupportedThinkingLevels(selectedModel).includes(effort)) {
        effort = undefined;
      }
    }
  }

  const model = aiModels.getModel(provider, modelId);

  if (model === undefined) {
    throw new Error(
      `AI registry model not found: provider=${provider}, purpose=${purpose}, model=${modelId}`,
    );
  }

  return { model, effort, serviceTier };
}

function getAiModelRuntimeConfig(
  provider: EAiProvider,
  purpose: EModelPurpose,
  preferences: TAiModelPreferences,
): TAiModelRuntimeConfig {
  const config = getAiModelConfig(
    provider,
    purpose,
    getAiModelPreference(preferences, provider, purpose),
  );
  return {
    model: config.model.id,
    effort: config.effort ?? "default",
    serviceTier: config.serviceTier ?? "default",
  };
}

export function getAiModelConfigs(
  provider: EAiProvider,
  preferences: TAiModelPreferences,
): Readonly<Record<EModelPurpose, TAiModelRuntimeConfig>> {
  return {
    [EModelPurpose.Utility]: getAiModelRuntimeConfig(provider, EModelPurpose.Utility, preferences),
    [EModelPurpose.Main]: getAiModelRuntimeConfig(provider, EModelPurpose.Main, preferences),
    [EModelPurpose.Specialist]: getAiModelRuntimeConfig(
      provider,
      EModelPurpose.Specialist,
      preferences,
    ),
    [EModelPurpose.SpecialistAccurate]: getAiModelRuntimeConfig(
      provider,
      EModelPurpose.SpecialistAccurate,
      preferences,
    ),
    [EModelPurpose.ScheduledTask]: getAiModelRuntimeConfig(
      provider,
      EModelPurpose.ScheduledTask,
      preferences,
    ),
  };
}

export function getAiApiKey(provider: EAiProvider): TOption<string> {
  return AI_PROVIDER_REGISTRY[provider].getApiKey();
}

// the reply for a failed model request whose cause the user must fix outside the chat, such as a
// rejected API key or used-up credit
export function describeAiProviderError(provider: string, errorMessage: string): TOption<string> {
  if (provider === EAiProvider.Anthropic) {
    return describeAnthropicError(errorMessage);
  }

  return undefined;
}
