import type { TOption } from "@bellaclaw/shared";
import type { TAccountError, TSession } from "../model/Account";
import type { EModelRole, TRoleModel } from "../model/Models";
import type { EThemeMode, TLoadable, TPersonality, TSettingsSnapshot } from "../model/Settings";
import { failureOf } from "./AccountRepository";
import type { SessionStore } from "./local/SessionStore";
import type { ThemeStore } from "./local/ThemeStore";
import type { ApiClient } from "./remote/ApiClient";
import type { TApiResult } from "./remote/ApiResult";
import {
  SModelCatalogBody,
  SModelStateBody,
  SPersonalityBody,
  type TModelUpdateBody,
} from "./remote/SettingsBodies";
import { toChatProviders, toModelSettings, toPersonality } from "./SettingsMapping";
import { MutableState } from "./State";

// Single source of truth for settings, as one snapshot: the account's models and personality and
// the plain chats' model list from the server, in memory only and loaded when a session starts,
// and the browser's theme, which
// applies at once and is kept in localStorage. A session that ends or changes drops the account's
// settings; the theme stays. An answer is applied only while the session that asked is still the
// current one.
export class SettingsRepository {
  readonly #api: ApiClient;
  readonly #sessionStore: SessionStore;
  readonly #themeStore: ThemeStore;
  // every change replaces the whole snapshot, so readers never see a provider list and selection
  // that disagree
  readonly settings: MutableState<TSettingsSnapshot>;
  // model changes started so far; a read that a change overtook drops its answer
  #modelChanges = 0;
  // reads of the models and of the model list started so far; a read that a newer one overtook
  // drops its answer
  #modelReads = 0;
  #chatModelReads = 0;

  constructor(api: ApiClient, sessionStore: SessionStore, themeStore: ThemeStore) {
    this.#api = api;
    this.#sessionStore = sessionStore;
    this.#themeStore = themeStore;
    this.settings = new MutableState<TSettingsSnapshot>(emptySnapshot(themeStore.theme));
    sessionStore.session.subscribe(() => this.#startSession());
    this.#startSession();
  }

  #startSession() {
    this.settings.update((settings) => emptySnapshot(settings.theme));

    if (this.#sessionStore.session.value !== undefined) {
      void this.#loadModels();
      void this.loadPersonality();
      void this.#loadChatModels();
    }
  }

  // reads the models again; the read finishes when the screen that asked for it is gone
  reloadModels() {
    void this.#loadModels();
  }

  // Reads the models; a failed load shows loading while it retries. The last refusal stays. No read
  // starts while a change is verified, and the answer of a read that a change or a newer read
  // overtook is dropped: their answer is newer.
  async #loadModels() {
    const session = this.#sessionStore.session.value;

    if (session === undefined || this.settings.value.isChangingModels) {
      return;
    }

    const changes = this.#modelChanges;
    this.#modelReads += 1;
    const read = this.#modelReads;
    this.#updateForSession(session, (it) => ({ ...it, models: retrying(it.models) }));
    const result = await this.#api.getSignedIn("/api/model", SModelStateBody);
    this.#updateForSession(session, (it) => {
      if (this.#modelChanges !== changes || this.#modelReads !== read) {
        return it;
      }

      const models = toLoadable(result, toModelSettings);

      // an answer equal to the models held keeps their object, so the screens see no change
      if (JSON.stringify(models) === JSON.stringify(it.models)) {
        return it;
      }

      return { ...it, models };
    });
  }

  // Reads again what a plain chat's model needs and failed to load: the account's models and the
  // model list. With refresh, the list is read even when one is held
  reloadChatModels(refresh: boolean) {
    const current = this.settings.value;

    if (current.models.kind === "failed") {
      void this.#loadModels();
    }

    if (refresh || current.chatModels.kind === "failed") {
      void this.#loadChatModels();
    }
  }

  // Reads the model list; a held list stays while it is read and when the read fails. A read that a
  // newer one overtook changes nothing
  async #loadChatModels() {
    const session = this.#sessionStore.session.value;

    if (session === undefined) {
      return;
    }

    this.#chatModelReads += 1;
    const read = this.#chatModelReads;
    this.#updateForSession(session, (it) => ({ ...it, chatModels: retrying(it.chatModels) }));
    const result = await this.#api.getSignedIn("/api/models", SModelCatalogBody);
    this.#updateForSession(session, (it) => {
      if (
        this.#chatModelReads !== read ||
        (result.kind !== "success" && it.chatModels.kind === "loaded")
      ) {
        return it;
      }

      return { ...it, chatModels: toLoadable(result, toChatProviders) };
    });
  }

  async loadPersonality() {
    const session = this.#sessionStore.session.value;

    if (session === undefined) {
      return;
    }

    this.#updateForSession(session, (it) => ({ ...it, personality: retrying(it.personality) }));
    const result = await this.#api.getSignedIn("/api/personality", SPersonalityBody);
    this.#updateForSession(session, (it) => ({
      ...it,
      personality: toLoadable(result, toPersonality),
    }));
  }

  // switches BellaClaw to another provider; the server verifies its models first. The current
  // provider changes nothing
  setProvider(providerId: string) {
    const models = this.settings.value.models;

    if (models.kind === "loaded" && models.value.providerId !== providerId) {
      this.#changeModels({ aiProvider: providerId });
    }
  }

  // Sends what differs from the role's current model, effort and service tier; nothing when nothing
  // does. The tier is sent only for a model that supports one.
  setRoleModel(role: EModelRole, model: TRoleModel) {
    const models = this.settings.value.models;

    if (models.kind !== "loaded") {
      return;
    }

    const current = models.value.roles[role];

    if (current === undefined) {
      return;
    }

    const body: TModelUpdateBody = { aiModelPurpose: role };
    let changed = false;

    if (model.model !== current.model) {
      body.aiModel = model.model;
      changed = true;
    }

    if (model.effort !== current.effort) {
      if (model.effort === undefined) {
        body.resetAiReasoningEffort = true;
      } else {
        body.aiReasoningEffort = model.effort;
      }

      changed = true;
    }

    const supportsServiceTier =
      models.value.models.find((it) => it.id === model.model)?.supportsServiceTier === true;

    if (supportsServiceTier && model.serviceTier !== current.serviceTier) {
      body.aiServiceTier = model.serviceTier;
      changed = true;
    }

    if (changed) {
      this.#changeModels(body);
    }
  }

  // gives the role its provider's default model and effort
  resetRole(role: EModelRole) {
    this.#changeModels({ aiModelPurpose: role, resetAiModel: true });
  }

  // stores personality; on success the snapshot holds the server's answer. Answers undefined on
  // success, else why it failed
  async savePersonality(personality: TPersonality): Promise<TOption<TAccountError>> {
    const session = this.#sessionStore.session.value;
    const result = await this.#api.putSignedIn(
      "/api/personality",
      {
        bellaPersona: personality.bellaClaw,
        plainChatsUseBellaPersona: personality.useInChats,
        plainChatsPersona: personality.chats,
      },
      SPersonalityBody,
    );

    if (result.kind !== "success") {
      return failureOf(result);
    }

    this.#updateForSession(session, (it) => ({
      ...it,
      personality: { kind: "loaded", value: toPersonality(result.value) },
    }));

    return undefined;
  }

  setThemeMode(mode: EThemeMode) {
    const theme = { ...this.settings.value.theme, mode };
    this.settings.update((settings) => ({ ...settings, theme }));
    this.#themeStore.save(theme);
  }

  // Sends body unless another change is being verified, and keeps it out of the screen's way until
  // the answer, which can take minutes. Leaving the screen does not drop it.
  #changeModels(body: TModelUpdateBody) {
    const session = this.#sessionStore.session.value;

    if (session === undefined || this.settings.value.isChangingModels) {
      return;
    }

    this.settings.update((it) => ({ ...it, isChangingModels: true, modelsChangeError: undefined }));
    this.#modelChanges += 1;
    void this.#api.putSignedInLongWait("/api/model", body, SModelStateBody).then((result) => {
      this.#updateForSession(session, (it) => {
        if (result.kind === "success") {
          return {
            ...it,
            models: { kind: "loaded", value: toModelSettings(result.value) },
            isChangingModels: false,
          };
        }

        return { ...it, isChangingModels: false, modelsChangeError: failureOf(result) };
      });
    });
  }

  #updateForSession(
    session: TOption<TSession>,
    change: (settings: TSettingsSnapshot) => TSettingsSnapshot,
  ) {
    if (session !== undefined && this.#sessionStore.session.value === session) {
      this.settings.update(change);
    }
  }
}

function emptySnapshot(theme: TSettingsSnapshot["theme"]): TSettingsSnapshot {
  return {
    models: { kind: "loading" },
    isChangingModels: false,
    modelsChangeError: undefined,
    personality: { kind: "loading" },
    chatModels: { kind: "loading" },
    theme,
  };
}

function retrying<T>(loadable: TLoadable<T>): TLoadable<T> {
  if (loadable.kind === "failed") {
    return { kind: "loading" };
  }

  return loadable;
}

function toLoadable<B, T>(result: TApiResult<B>, transform: (body: B) => T): TLoadable<T> {
  if (result.kind === "success") {
    return { kind: "loaded", value: transform(result.value) };
  }

  return { kind: "failed", error: failureOf(result) };
}
