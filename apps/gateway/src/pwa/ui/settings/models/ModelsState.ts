import type { TOption } from "@bellaclaw/shared";
import type { SettingsRepository } from "../../../data/SettingsRepository";
import { derived, MutableState, type TState } from "../../../data/State";
import type { TAccountError } from "../../../model/Account";
import {
  type EEffort,
  EModelRole,
  type EServiceTier,
  modelName,
  type TAiModel,
  type TModelSettings,
  type TRoleModel,
} from "../../../model/Models";

// model is the model's name; effort undefined is the model's own default
export type TRoleRow = {
  role: EModelRole;
  model: string;
  effort: TOption<EEffort>;
  serviceTier: EServiceTier;
};

// The role sheet's unsaved choice of one of models by id; Save sends it, Reset restores the
// provider's default. efforts: the model's own default (undefined), then the efforts the model
// supports. showsServiceTier: the tier is offered only for a model that supports one
export type TRoleEditorState = {
  role: EModelRole;
  models: TAiModel[];
  model: string;
  effort: TOption<EEffort>;
  serviceTier: EServiceTier;
  efforts: TOption<EEffort>[];
  showsServiceTier: boolean;
};

// isChanging: the server verifies a change; the screen takes no other. changeError: why the
// server refused the last change
export type TModelsUiState = {
  isLoading: boolean;
  loadError: TOption<TAccountError>;
  providers: string[];
  providerId: string;
  roles: TRoleRow[];
  isChanging: boolean;
  changeError: TOption<TAccountError>;
  editor: TOption<TRoleEditorState>;
};

// the open role sheet's unsaved choice; the sheet's model list comes from the settings
type TEditorDraft = { role: EModelRole; model: TRoleModel };

const EMPTY: TModelsUiState = {
  isLoading: true,
  loadError: undefined,
  providers: [],
  providerId: "",
  roles: [],
  isChanging: false,
  changeError: undefined,
  editor: undefined,
};

// Reads the models again when the screen opens; shows what the server answered, never what was
// asked for.
export class ModelsState {
  readonly #settings: SettingsRepository;
  readonly #editor = new MutableState<TOption<TEditorDraft>>(undefined);
  readonly uiState: TState<TModelsUiState>;

  constructor(settings: SettingsRepository) {
    this.#settings = settings;
    this.uiState = derived([settings.settings, this.#editor], () => {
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
        const model = models.roles[role];

        if (model !== undefined) {
          roles.push({ role, ...model, model: modelName(models, model.model) });
        }
      }

      let editor: TOption<TRoleEditorState>;
      const draft = this.#openDraft();

      if (draft !== undefined) {
        const selected = models.models.find((model) => model.id === draft.model.model);
        editor = {
          role: draft.role,
          models: models.models,
          ...draft.model,
          efforts: [undefined, ...(selected?.efforts ?? [])],
          showsServiceTier: selected?.supportsServiceTier === true,
        };
      }

      return {
        isLoading: false,
        loadError: undefined,
        providers: models.providers,
        providerId: models.providerId,
        roles,
        isChanging: snapshot.isChangingModels,
        changeError: snapshot.modelsChangeError,
        editor,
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

  // no sheet opens while a change is being verified
  openRole(role: EModelRole) {
    const snapshot = this.#settings.settings.value;

    if (snapshot.isChangingModels || snapshot.models.kind !== "loaded") {
      return;
    }

    const model = snapshot.models.value.roles[role];

    if (model !== undefined) {
      this.#editor.value = { role, model };
    }
  }

  // an effort the new model does not support falls back to the model's own default
  onEditorModel(modelId: string) {
    const draft = this.#editor.value;
    const models = this.#loadedModels();

    if (draft === undefined || models === undefined) {
      return;
    }

    const efforts = models.models.find((model) => model.id === modelId)?.efforts ?? [];
    let effort = draft.model.effort;

    if (effort !== undefined && !efforts.includes(effort)) {
      effort = undefined;
    }

    this.#editor.value = { ...draft, model: { ...draft.model, model: modelId, effort } };
  }

  onEditorEffort(effort: TOption<EEffort>) {
    const draft = this.#editor.value;

    if (draft !== undefined) {
      this.#editor.value = { ...draft, model: { ...draft.model, effort } };
    }
  }

  onEditorServiceTier(serviceTier: EServiceTier) {
    const draft = this.#editor.value;

    if (draft !== undefined) {
      this.#editor.value = { ...draft, model: { ...draft.model, serviceTier } };
    }
  }

  saveRole() {
    const draft = this.#openDraft();
    this.#editor.value = undefined;

    if (draft !== undefined) {
      this.#settings.setRoleModel(draft.role, draft.model);
    }
  }

  resetRole() {
    const draft = this.#openDraft();
    this.#editor.value = undefined;

    if (draft !== undefined) {
      this.#settings.resetRole(draft.role);
    }
  }

  dismissEditor() {
    this.#editor.value = undefined;
  }

  #loadedModels(): TOption<TModelSettings> {
    const models = this.#settings.settings.value.models;

    if (models.kind === "loaded") {
      return models.value;
    }

    return undefined;
  }

  // The draft while its sheet is open: settings that lack its model, or that model's effort, close
  // the sheet and drop the draft, so settings that have them again do not reopen it.
  #openDraft(): TOption<TEditorDraft> {
    const draft = this.#editor.value;
    const model = this.#loadedModels()?.models.find((it) => it.id === draft?.model.model);
    const effort = draft?.model.effort;

    if (model === undefined || (effort !== undefined && !model.efforts.includes(effort))) {
      if (draft !== undefined) {
        this.#editor.value = undefined;
      }

      return undefined;
    }

    return draft;
  }
}
