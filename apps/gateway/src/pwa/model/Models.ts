import type { TOption } from "@bellaclaw/shared";

// a reasoning effort, as the server names it
export enum EEffort {
  Off = "off",
  Minimal = "minimal",
  Low = "low",
  Medium = "medium",
  High = "high",
  Xhigh = "xhigh",
  Max = "max",
}

// a service tier, as the server names it; Default is no tier
export enum EServiceTier {
  Default = "default",
  Flex = "flex",
  Priority = "priority",
}

// a model role, as the server names its purpose
export enum EModelRole {
  Utility = "Utility",
  Main = "Main",
  Specialist = "Specialist",
  SpecialistAccurate = "SpecialistAccurate",
  ScheduledTask = "ScheduledTask",
}

// one model of a provider, with the efforts it supports and whether it takes a service tier (a
// plain chat's list does not say)
export type TAiModel = {
  id: string;
  name: string;
  efforts: EEffort[];
  supportsServiceTier: boolean;
};

// a provider a plain chat may use, with its models; a send can use it now only when it isUsable
export type TChatProvider = { id: string; isUsable: boolean; models: TAiModel[] };

// provider, model and effort picked for one plain chat
export type TModelChoice = { providerId: string; model: string; effort: EEffort };

// a role's model id, its effort (undefined: the model's own default) and its service tier
export type TRoleModel = {
  model: string;
  effort: TOption<EEffort>;
  serviceTier: EServiceTier;
};

// BellaClaw's models as the server has them: the provider providerId, one of providers, a model
// per role, and that provider's models
export type TModelSettings = {
  providerId: string;
  providers: string[];
  roles: Partial<Record<EModelRole, TRoleModel>>;
  models: TAiModel[];
};

// the model's name, or its id when the provider no longer lists it
export function modelName(settings: TModelSettings, id: string): string {
  return settings.models.find((model) => model.id === id)?.name ?? id;
}
