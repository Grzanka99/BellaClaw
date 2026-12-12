// The server's settings bodies to the app's types. The server's names of efforts, tiers and
// purposes are the enums' values.
import type { TOption } from "@bellaclaw/shared";
import {
  EEffort,
  EModelRole,
  EServiceTier,
  type TAiModel,
  type TChatProvider,
  type TModelChoice,
  type TModelSettings,
  type TRoleModel,
} from "../model/Models";
import type { TPersonality } from "../model/Settings";
import type { TModelBody } from "./remote/ChatBodies";
import type { TModelCatalogBody, TModelStateBody, TPersonalityBody } from "./remote/SettingsBodies";

// `default` and anything unknown read as undefined: the model's own default
function effortOf(name: string): TOption<EEffort> {
  return Object.values(EEffort).find((effort) => effort === name);
}

export function toModelBody(model: TModelChoice): TModelBody {
  return { provider: model.providerId, model: model.model, effort: model.effort };
}

export function toModelSettings(body: TModelStateBody): TModelSettings {
  const roles: Partial<Record<EModelRole, TRoleModel>> = {};

  for (const purpose of body.purposes) {
    const role = Object.values(EModelRole).find((value) => value === purpose.purpose);

    if (role === undefined) {
      continue;
    }

    roles[role] = {
      model: purpose.model,
      effort: effortOf(purpose.effort),
      // anything unknown reads as the default tier
      serviceTier:
        Object.values(EServiceTier).find((tier) => tier === purpose.serviceTier) ??
        EServiceTier.Default,
    };
  }

  return {
    providerId: body.provider,
    providers: body.providers,
    roles,
    models: body.availableModels.map(toAiModel),
  };
}

export function toChatProviders(body: TModelCatalogBody): TChatProvider[] {
  return body.providers.map((provider) => ({
    id: provider.id,
    isUsable: provider.usable,
    models: provider.models.map(toAiModel),
  }));
}

function toAiModel(model: TModelStateBody["availableModels"][number]): TAiModel {
  return {
    id: model.id,
    name: model.name,
    efforts: model.supportedEfforts.flatMap((name) => effortOf(name) ?? []),
    supportsServiceTier: model.supportsServiceTier,
  };
}

export function toPersonality(body: TPersonalityBody): TPersonality {
  return {
    bellaClaw: body.bellaPersona,
    useInChats: body.plainChatsUseBellaPersona,
    chats: body.plainChatsPersona,
  };
}
