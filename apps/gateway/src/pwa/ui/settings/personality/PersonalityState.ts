import type { TOption } from "@bellaclaw/shared";
import type { SettingsRepository } from "../../../data/SettingsRepository";
import { derived, MutableState, type TState } from "../../../data/State";
import type { TAccountError } from "../../../model/Account";
import type { TPersonality } from "../../../model/Settings";

// canSave: the edits differ from what is saved and no save is running. saveError: why the server
// refused the last save; the edits stay. isSaved: set once the edits are stored; the screen closes
// and reports back with onSaveHandled. The fields take no input while isSaving or isSaved
export type TPersonalityUiState = {
  isLoading: boolean;
  loadError: TOption<TAccountError>;
  bellaClaw: string;
  useInChats: boolean;
  chats: string;
  canSave: boolean;
  isSaving: boolean;
  saveError: TOption<TAccountError>;
  isSaved: boolean;
};

type TSave = { isRunning: boolean; error: TOption<TAccountError>; isDone: boolean };

const IDLE: TSave = { isRunning: false, error: undefined, isDone: false };

const EMPTY: TPersonalityUiState = {
  isLoading: true,
  loadError: undefined,
  bellaClaw: "",
  useInChats: true,
  chats: "",
  canSave: false,
  isSaving: false,
  saveError: undefined,
  isSaved: false,
};

// Edits a draft of the personality, kept while the screen is open; nothing is stored until save.
export class PersonalityState {
  readonly #settings: SettingsRepository;
  readonly #draft = new MutableState<TOption<TPersonality>>(undefined);
  readonly #save = new MutableState<TSave>(IDLE);
  readonly uiState: TState<TPersonalityUiState>;

  constructor(settings: SettingsRepository) {
    this.#settings = settings;
    this.uiState = derived([settings.settings, this.#draft, this.#save], () => {
      const loaded = settings.settings.value.personality;

      if (loaded.kind === "loading") {
        return EMPTY;
      }

      if (loaded.kind === "failed") {
        return { ...EMPTY, isLoading: false, loadError: loaded.error };
      }

      const saved = loaded.value;
      const draft = this.#draft.value;
      const save = this.#save.value;
      const shown = draft ?? saved;
      const differs =
        draft !== undefined &&
        (draft.bellaClaw !== saved.bellaClaw ||
          draft.useInChats !== saved.useInChats ||
          draft.chats !== saved.chats);

      return {
        isLoading: false,
        loadError: undefined,
        ...shown,
        canSave: differs && !save.isRunning,
        isSaving: save.isRunning,
        saveError: save.error,
        isSaved: save.isDone,
      };
    });
  }

  retry() {
    void this.#settings.loadPersonality();
  }

  onBellaClawChange(text: string) {
    this.#edit((it) => ({ ...it, bellaClaw: text }));
  }

  onUseInChatsChange(enabled: boolean) {
    this.#edit((it) => ({ ...it, useInChats: enabled }));
  }

  onChatsChange(text: string) {
    this.#edit((it) => ({ ...it, chats: text }));
  }

  // a refusal keeps the draft and shows why
  async save() {
    const edited = this.#draft.value;

    if (edited === undefined || this.#save.value.isRunning) {
      return;
    }

    this.#save.value = { ...IDLE, isRunning: true };
    const error = await this.#settings.savePersonality(edited);

    if (error === undefined) {
      this.#draft.value = undefined;
      this.#save.value = { ...IDLE, isDone: true };
    } else {
      this.#save.value = { ...IDLE, error };
    }
  }

  // the screen acted on isSaved
  onSaveHandled() {
    this.#save.value = IDLE;
  }

  // Edits start from the loaded personality; there is nothing to edit before it arrives. None is
  // taken while a save runs or after it succeeded, until the screen closes.
  #edit(change: (personality: TPersonality) => TPersonality) {
    const save = this.#save.value;
    const loaded = this.#settings.settings.value.personality;

    if (save.isRunning || save.isDone) {
      return;
    }

    let base = this.#draft.value;

    if (base === undefined && loaded.kind === "loaded") {
      base = loaded.value;
    }

    if (base !== undefined) {
      this.#draft.value = change(base);
    }
  }
}
