import type { TOption } from "@bellaclaw/shared";
import type { ChatRepository } from "../../data/ChatRepository";
import type { SettingsRepository } from "../../data/SettingsRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TAccountError } from "../../model/Account";
import { EBotIcon, type TBot } from "../../model/Chat";
import { EEffort, EModelRole, type TAiModel, type TModelSettings } from "../../model/Models";

// a bot's settings as the screen edits them: model of providerId
export type TBotDraft = {
  name: string;
  icon: EBotIcon;
  providerId: string;
  model: string;
  effort: EEffort;
  instructions: string;
  description: string;
};

// The New bot screen, or the settings of a bot: isNew tells which. title: the bot's name as stored;
// empty on New bot. position: the bot's place among the bots, oldest first (a new bot's comes
// last), which picks its colour. models: the account's provider's models. efforts: the efforts of
// the draft's model, from the catalog entry of the draft's own provider. canSave: name,
// instructions and description are filled and, for a stored bot, something changed; no request
// runs. isSaving: a create, save or delete runs. saveError: why the server refused the last create,
// save or delete; the edits stay. isSaved: set once the edits are stored; the screen closes and
// reports back with onDoneHandled. createdChatId: the new bot's chat once it is created; it opens,
// and the screen reports back with onDoneHandled. isMissing: the list no longer has the bot, as
// after its delete; BellaClaw's chat then shows. isEditable: no field takes input while a request
// runs or after it succeeded
export type TBotSettingsUiState = {
  isNew: boolean;
  isLoading: boolean;
  loadError: TOption<TAccountError>;
  title: string;
  draft: TBotDraft;
  position: number;
  models: TAiModel[];
  efforts: EEffort[];
  canSave: boolean;
  isSaving: boolean;
  saveError: TOption<TAccountError>;
  isSaved: boolean;
  createdChatId: TOption<string>;
  isMissing: boolean;
  isEditable: boolean;
};

type TRequest = {
  isRunning: boolean;
  error: TOption<TAccountError>;
  isSaved: boolean;
  createdChatId: TOption<string>;
};

const IDLE: TRequest = {
  isRunning: false,
  error: undefined,
  isSaved: false,
  createdChatId: undefined,
};

const EMPTY_DRAFT: TBotDraft = {
  name: "",
  icon: EBotIcon.BakeryDining,
  providerId: "",
  model: "",
  effort: EEffort.Medium,
  instructions: "",
  description: "",
};

const EMPTY: TBotSettingsUiState = {
  isNew: true,
  isLoading: true,
  loadError: undefined,
  title: "",
  draft: EMPTY_DRAFT,
  position: 0,
  models: [],
  efforts: [],
  canSave: false,
  isSaving: false,
  saveError: undefined,
  isSaved: false,
  createdChatId: undefined,
  isMissing: false,
  isEditable: true,
};

// The New bot screen when chatId is undefined, else the settings of the bot chatId. Edits a draft
// kept while the screen is open; nothing is stored until save creates the bot or stores its
// settings.
export class BotSettingsState {
  readonly #chatId: TOption<string>;
  readonly #chats: ChatRepository;
  readonly #settings: SettingsRepository;
  readonly #draft = new MutableState<TOption<TBotDraft>>(undefined);
  readonly #request = new MutableState<TRequest>(IDLE);
  readonly uiState: TState<TBotSettingsUiState>;

  constructor(options: {
    chats: ChatRepository;
    settings: SettingsRepository;
    chatId: TOption<string>;
  }) {
    const { chats, settings, chatId } = options;
    this.#chatId = chatId;
    this.#chats = chats;
    this.#settings = settings;
    const isNew = chatId === undefined;
    // the stored bot: none on New bot
    let lookup: TOption<ReturnType<ChatRepository["chat"]>>;
    const sources: TState<unknown>[] = [chats.bots, settings.settings, this.#draft, this.#request];

    if (chatId !== undefined) {
      lookup = chats.chat(chatId);
      sources.push(lookup);
    }

    this.uiState = derived(sources, () => {
      const snapshot = settings.settings.value;
      const loaded = snapshot.models;

      if (loaded.kind === "loading") {
        return { ...EMPTY, isNew };
      }

      if (loaded.kind === "failed") {
        return { ...EMPTY, isNew, isLoading: false, loadError: loaded.error };
      }

      const models = loaded.value;
      let stored: TOption<TBot>;

      if (lookup !== undefined) {
        const found = lookup.value;

        if (found.kind === "waiting") {
          return { ...EMPTY, isNew };
        }

        if (found.kind === "found" && found.chat.kind === "bot") {
          stored = found.chat;
        }
      }

      if (!isNew && stored === undefined) {
        return { ...EMPTY, isNew, isLoading: false, isMissing: true };
      }

      let saved = newDraft(models);
      let position = chats.bots.value.length;

      if (stored !== undefined) {
        const bot = stored;
        saved = {
          name: bot.name,
          icon: bot.icon,
          providerId: bot.model.providerId,
          model: bot.model.model,
          effort: bot.model.effort,
          instructions: bot.instructions,
          description: bot.description,
        };
        position = Math.max(
          0,
          chats.bots.value.findIndex((it) => it.id === bot.id),
        );
      }

      const shown = this.#draft.value ?? saved;
      const request = this.#request.value;
      const isFilled =
        shown.name.trim() !== "" &&
        shown.instructions.trim() !== "" &&
        shown.description.trim() !== "";
      const differs =
        shown.name !== saved.name ||
        shown.icon !== saved.icon ||
        shown.providerId !== saved.providerId ||
        shown.model !== saved.model ||
        shown.effort !== saved.effort ||
        shown.instructions !== saved.instructions ||
        shown.description !== saved.description;
      let providerModels: TOption<TAiModel[]> = models.models;

      if (shown.providerId !== models.providerId) {
        providerModels = undefined;

        if (snapshot.chatModels.kind === "loaded") {
          providerModels = snapshot.chatModels.value.find(
            (provider) => provider.id === shown.providerId,
          )?.models;
        }
      }

      return {
        isNew,
        isLoading: false,
        loadError: undefined,
        title: stored?.name ?? "",
        draft: shown,
        position,
        models: models.models,
        efforts: providerModels?.find((model) => model.id === shown.model)?.efforts ?? [],
        canSave: isFilled && (isNew || differs) && !request.isRunning,
        isSaving: request.isRunning,
        saveError: request.error,
        isSaved: request.isSaved,
        createdChatId: request.createdChatId,
        isMissing: false,
        isEditable: !request.isRunning && !request.isSaved && request.createdChatId === undefined,
      };
    });
  }

  retry() {
    this.#settings.reloadModels();
  }

  onNameChange(text: string) {
    this.#edit((it) => ({ ...it, name: text }));
  }

  onIconChange(icon: EBotIcon) {
    this.#edit((it) => ({ ...it, icon }));
  }

  // picks model of the account's provider; the effort stays if the model supports it
  onModelChange(model: string) {
    const loaded = this.#settings.settings.value.models;

    if (loaded.kind !== "loaded") {
      return;
    }

    const efforts = loaded.value.models.find((it) => it.id === model)?.efforts ?? [];
    this.#edit((it) => ({
      ...it,
      providerId: loaded.value.providerId,
      model,
      effort: effortOf(it.effort, efforts),
    }));
  }

  onEffortChange(effort: EEffort) {
    this.#edit((it) => ({ ...it, effort }));
  }

  onInstructionsChange(text: string) {
    this.#edit((it) => ({ ...it, instructions: text }));
  }

  onDescriptionChange(text: string) {
    this.#edit((it) => ({ ...it, description: text }));
  }

  // creates the bot, or stores the bot's settings; a refusal keeps the draft and shows why
  async save() {
    const state = this.uiState.value;

    if (!state.canSave) {
      return;
    }

    const shown = state.draft;
    const name = shown.name.trim();
    const instructions = shown.instructions.trim();
    const description = shown.description.trim();
    const model = { providerId: shown.providerId, model: shown.model, effort: shown.effort };
    this.#request.value = { ...IDLE, isRunning: true };

    if (this.#chatId === undefined) {
      const result = await this.#chats.createBot(
        name,
        shown.icon,
        description,
        instructions,
        model,
      );

      if (result.kind === "created") {
        this.#draft.value = undefined;
        this.#request.value = { ...IDLE, createdChatId: result.chatId };
      } else {
        this.#request.value = { ...IDLE, error: result.error };
      }

      return;
    }

    const error = await this.#chats.changeBot({
      kind: "bot",
      id: this.#chatId,
      name,
      icon: shown.icon,
      description,
      instructions,
      model,
    });

    if (error === undefined) {
      this.#draft.value = undefined;
      this.#request.value = { ...IDLE, isSaved: true };
    } else {
      this.#request.value = { ...IDLE, error };
    }
  }

  // deletes the bot with its history; once the list no longer has it, the screen is isMissing
  async delete() {
    if (this.#chatId === undefined || this.#request.value.isRunning) {
      return;
    }

    this.#request.value = { ...IDLE, isRunning: true };
    const error = await this.#chats.deleteBot(this.#chatId);
    this.#request.value = { ...IDLE, error };
  }

  // the screen acted on isSaved or createdChatId
  onDoneHandled() {
    this.#request.value = IDLE;
  }

  // edits start from what the screen shows; none is taken while a request runs or after it
  // succeeded
  #edit(change: (draft: TBotDraft) => TBotDraft) {
    const state = this.uiState.value;

    if (!state.isEditable) {
      return;
    }

    this.#draft.value = change(state.draft);
  }
}

// A new bot starts on the account's provider and Main's model at Main's effort, or for the model's
// default the effort effortOf picks
function newDraft(models: TModelSettings): TBotDraft {
  const main = models.roles[EModelRole.Main];
  const model = main?.model ?? "";
  const efforts = models.models.find((it) => it.id === model)?.efforts ?? [];

  return {
    ...EMPTY_DRAFT,
    providerId: models.providerId,
    model,
    effort: main?.effort ?? effortOf(undefined, efforts),
  };
}

// wanted if efforts lists it, else Medium if listed, else the first; a bot always stores a concrete
// effort
function effortOf(wanted: TOption<EEffort>, efforts: EEffort[]): EEffort {
  if (wanted !== undefined && efforts.includes(wanted)) {
    return wanted;
  }

  if (efforts.includes(EEffort.Medium)) {
    return EEffort.Medium;
  }

  return efforts[0] ?? EEffort.Medium;
}
