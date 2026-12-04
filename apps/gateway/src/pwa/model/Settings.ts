import type { TOption } from "@bellaclaw/shared";
import type { TAccountError } from "./Account";
import type { TModelSettings } from "./Models";

export enum EThemeMode {
  System = "system",
  Light = "light",
  Dark = "dark",
}

export type TThemeSettings = { mode: EThemeMode };

export type TPersonality = { bellaClaw: string; useInChats: boolean; chats: string };

// settings the server holds: loading until the first answer, then loaded, or why the load failed
export type TLoadable<T> =
  | { kind: "loading" }
  | { kind: "loaded"; value: T }
  | { kind: "failed"; error: TAccountError };

export function mapLoadable<T, R>(
  loadable: TLoadable<T>,
  transform: (value: T) => R,
): TLoadable<R> {
  if (loadable.kind === "loaded") {
    return { kind: "loaded", value: transform(loadable.value) };
  }

  return loadable;
}

// Every setting as one value: the account's models and personality from the server, and the
// browser's theme. isChangingModels: the server verifies a change of models; no second change
// starts meanwhile. modelsChangeError: why the server refused the last change of models
export type TSettingsSnapshot = {
  models: TLoadable<TModelSettings>;
  isChangingModels: boolean;
  modelsChangeError: TOption<TAccountError>;
  personality: TLoadable<TPersonality>;
  theme: TThemeSettings;
};
