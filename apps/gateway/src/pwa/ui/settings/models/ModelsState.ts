import type { TOption } from "@bellaclaw/shared";
import type { SettingsRepository } from "../../../data/SettingsRepository";
import { derived, type TState } from "../../../data/State";
import type { TAccountError } from "../../../model/Account";
import {
  type EEffort,
  EModelRole,
  type EServiceTier,
  modelName,
  type TAiModel,
  type TRoleModel,
} from "../../../model/Models";

// A role as the server has it: its model by id with its modelName, its effort (undefined: the
// model's own default) and service tier, and what its row offers: efforts, the model's own default
// (undefined) then those the model supports, and the tier only when showsServiceTier
export type TRoleRow = {
  role: EModelRole;
  model: string;
  modelName: string;
  effort: TOption<EEffort>;
  serviceTier: EServiceTier;
  efforts: TOption<EEffort>[];
  showsServiceTier: boolean;
};

// models: the provider's models, which every role's row offers. isChanging: the server verifies a
// change; the screen takes no other. changeError: why the server refused the last change
export type TModelsUiState = {
  isLoading: boolean;
  loadError: TOption<TAccountError>;
  providers: string[];
  providerId: string;
  models: TAiModel[];
  roles: TRoleRow[];
  isChanging: boolean;
  changeError: TOption<TAccountError>;
};

const EMPTY: TModelsUiState = {
  isLoading: true,
  loadError: undefined,
  providers: [],
  providerId: "",
  models: [],
  roles: [],
  isChanging: false,
  changeError: undefined,
};

// Reads the models again when the screen opens; shows what the server answered, never what was
// asked for. A tap on a role's model, effort or tier sends it at once; none is taken while a change
// is being verified.
export class ModelsState {
  readonly #settings: SettingsRepository;
  readonly uiState: TState<TModelsUiState>;

  constructor(settings: SettingsRepository) {
    this.#settings = settings;
    this.uiState = derived([settings.settings], () => {
      const snapshot = settings.settings.value;
      const loaded = snapshot.models;

      if (loaded.kind === "loading") {
        return EMPTY;
      }

      if (loaded.kind === "failed") {
        return { ...EMPTY, isLoading: false, loadError: loaded.error };
      }

      const models = loaded.value;
      const roles: TRoleRow[] = [];

      for (const role of Object.values(EModelRole)) {
        const current = models.roles[role];

        if (current !== undefined) {
          const model = models.models.find((it) => it.id === current.model);
          roles.push({
            role,
            ...current,
            modelName: modelName(models, current.model),
            efforts: [undefined, ...(model?.efforts ?? [])],
            showsServiceTier: model?.supportsServiceTier === true,
          });
        }
      }

      return {
        isLoading: false,
        loadError: undefined,
        providers: models.providers,
        providerId: models.providerId,
        models: models.models,
        roles,
        isChanging: snapshot.isChangingModels,
        changeError: snapshot.modelsChangeError,
      };
    });
    this.retry();
  }

  retry() {
    this.#settings.reloadModels();
  }

  selectProvider(providerId: string) {
    this.#settings.setProvider(providerId);
  }

  // an effort the new model does not support falls back to the model's own default
  selectModel(role: EModelRole, modelId: string) {
    const models = this.#settings.settings.value.models;

    if (models.kind !== "loaded") {
      return;
    }

    const efforts = models.value.models.find((model) => model.id === modelId)?.efforts ?? [];
    this.#change(role, (current) => {
      let effort = current.effort;

      if (effort !== undefined && !efforts.includes(effort)) {
        effort = undefined;
      }

      return { ...current, model: modelId, effort };
    });
  }

  selectEffort(role: EModelRole, effort: TOption<EEffort>) {
    this.#change(role, (current) => ({ ...current, effort }));
  }

  selectServiceTier(role: EModelRole, serviceTier: EServiceTier) {
    this.#change(role, (current) => ({ ...current, serviceTier }));
  }

  resetRole(role: EModelRole) {
    this.#settings.resetRole(role);
  }

  // sends the role's model as the server has it, changed by edit; the repository sends only what
  // differs
  #change(role: EModelRole, edit: (current: TRoleModel) => TRoleModel) {
    const models = this.#settings.settings.value.models;

    if (models.kind !== "loaded") {
      return;
    }

    const current = models.value.roles[role];

    if (current !== undefined) {
      this.#settings.setRoleModel(role, edit(current));
    }
  }
}
