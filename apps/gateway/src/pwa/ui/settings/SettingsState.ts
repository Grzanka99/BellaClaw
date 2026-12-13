import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../../data/AccountRepository";
import type { PushRepository } from "../../data/push/PushRepository";
import type { ServerRepository } from "../../data/ServerRepository";
import type { SettingsRepository } from "../../data/SettingsRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TAccountError } from "../../model/Account";
import { EModelRole, modelName } from "../../model/Models";
import { EPushState, type TPushError } from "../../model/Push";
import { EServerUpdateState, type TServer } from "../../model/Server";
import { type EThemeMode, mapLoadable, type TLoadable } from "../../model/Settings";

// the provider and the Main role's model name
export type TModelsSummary = { provider: string; mainModel: string };

// The Server row: the running commit and the latest run's step, undefined before the first;
// isFailed when that run failed, isRunning while it runs
export type TServerRowState = {
  commit: string;
  step: TOption<string>;
  isFailed: boolean;
  isRunning: boolean;
};

// serverUrl: the page's own origin, which is the server. isHomeScreenSheetShown: the Notifications
// row opened the Add to Home Screen steps
export type TSettingsUiState = {
  models: TLoadable<TModelsSummary>;
  personalityInChats: TLoadable<boolean>;
  themeMode: EThemeMode;
  notifications: EPushState;
  // why turning notifications on failed; a tap on the row tries again
  notificationsError: TOption<TPushError>;
  isHomeScreenSheetShown: boolean;
  username: string;
  serverUrl: string;
  isSigningOut: boolean;
  signOutError: TOption<TAccountError>;
  // undefined, and the row hidden, unless the account may update the server
  server: TOption<TServerRowState>;
};

type TSignOut = { isRunning: boolean; error: TOption<TAccountError> };

// Settings: summaries of the models and the personality, the theme and notifications rows, the
// account and the server, read again as Settings opens.
export class SettingsState {
  readonly #accounts: AccountRepository;
  readonly #push: PushRepository;
  readonly #server: ServerRepository;
  readonly #signOut = new MutableState<TSignOut>({ isRunning: false, error: undefined });
  readonly #homeScreenSheet = new MutableState(false);
  readonly uiState: TState<TSettingsUiState>;

  constructor(
    settings: SettingsRepository,
    accounts: AccountRepository,
    push: PushRepository,
    server: ServerRepository,
  ) {
    this.#accounts = accounts;
    this.#push = push;
    this.#server = server;
    this.uiState = derived(
      [
        settings.settings,
        accounts.session,
        this.#signOut,
        push.state,
        push.registrationError,
        this.#homeScreenSheet,
        server.server,
      ],
      () => ({
        models: mapLoadable(settings.settings.value.models, (models) => {
          let mainModel = "";
          const main = models.roles[EModelRole.Main];

          if (main !== undefined) {
            mainModel = modelName(models, main.model);
          }

          return { provider: models.providerId, mainModel };
        }),
        personalityInChats: mapLoadable(
          settings.settings.value.personality,
          (personality) => personality.useInChats,
        ),
        themeMode: settings.settings.value.theme.mode,
        notifications: push.state.value,
        notificationsError: push.registrationError.value,
        isHomeScreenSheetShown: this.#homeScreenSheet.value,
        username: accounts.session.value?.username ?? "",
        serverUrl: accounts.origin,
        isSigningOut: this.#signOut.value.isRunning,
        signOutError: this.#signOut.value.error,
        server: serverRow(server.server.value),
      }),
    );
    server.refresh();
  }

  updateServer() {
    this.#server.update();
  }

  // The Notifications row: turns them on or off; on iPhone outside the Home Screen it shows the
  // steps to add the app there. Blocked and unavailable do nothing: only the browser's site
  // settings change those
  onNotifications() {
    const state = this.#push.state.value;

    if (state === EPushState.On) {
      void this.#push.turnOff();
    } else if (state === EPushState.Off) {
      void this.#push.turnOn();
    } else if (state === EPushState.HomeScreen) {
      this.#homeScreenSheet.value = true;
    }
  }

  closeHomeScreenSheet() {
    this.#homeScreenSheet.value = false;
  }

  // a success or a 401 ends the session, which returns the app to sign-in; another failure keeps
  // it and shows why
  async signOut() {
    if (this.#signOut.value.isRunning) {
      return;
    }

    this.#signOut.value = { isRunning: true, error: undefined };
    const error = await this.#accounts.signOut();
    this.#signOut.value = { isRunning: false, error };
  }
}

function serverRow(server: TOption<TServer>): TOption<TServerRowState> {
  if (server === undefined || !server.canUpdate || server.commit === undefined) {
    return undefined;
  }

  return {
    commit: server.commit,
    step: server.update?.text,
    isFailed: server.update?.state === EServerUpdateState.Failed,
    isRunning: server.update?.state === EServerUpdateState.Running,
  };
}
