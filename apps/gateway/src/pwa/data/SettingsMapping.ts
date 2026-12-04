// The server's settings bodies to the app's types. The server's names of efforts, tiers and
// purposes are the enums' values.
import type { TOption } from "@bellaclaw/shared";
import {
  EEffort,
  EModelRole,
  EServiceTier,
  type TAiModel,
  type TModelSettings,
  type TRoleModel,
} from "../model/Models";
import type { TPersonality } from "../model/Settings";
import type { TModelStateBody, TPersonalityBody } from "./remote/SettingsBodies";

// `default` and anything unknown read as undefined: the model's own default
function effortOf(name: string): TOption<EEffort> {
  return Object.values(EEffort).find((effort) => effort === name);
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

  const models: TAiModel[] = body.availableModels.map((model) => ({
    id: model.id,
    name: model.name,
    efforts: model.supportedEfforts.flatMap((name) => effortOf(name) ?? []),
    supportsServiceTier: model.supportsServiceTier,
  }));

  return { providerId: body.provider, providers: body.providers, roles, models };
}

export function toPersonality(body: TPersonalityBody): TPersonality {
  return {
    bellaClaw: body.bellaPersona,
    useInChats: body.plainChatsUseBellaPersona,
    chats: body.plainChatsPersona,
  };
}
