import type { TOption } from "@bellaclaw/shared";
import type { TServer } from "../model/Server";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import type { TApiResult } from "./remote/ApiResult";
import { SServerBody, type TServerBody } from "./remote/ServerBodies";
import { MutableState, type TState } from "./State";

// The server's commit and its update from the gateway, held in memory for the current session;
// undefined until read and unless the account may update the server. It is read again whenever refresh is called: Settings opening and the live
// stream's `server` events. Reads and the start go one request at a time; a failed one keeps what
// was read before
export class ServerRepository {
  readonly #api: ApiClient;
  readonly #server = new MutableState<TOption<TServer>>(undefined);
  #requests: Promise<void> = Promise.resolve();

  readonly server: TState<TOption<TServer>> = this.#server;

  constructor(api: ApiClient, sessionStore: SessionStore) {
    this.#api = api;
    sessionStore.session.subscribe(() => {
      this.#server.value = undefined;
    });
  }

  // reads the server again
  refresh() {
    this.#requests = this.#requests.then(async () => {
      this.#keep(await this.#api.getSignedIn("/api/server", SServerBody));
    });
  }

  // starts the server's update and keeps the run the server answers
  update() {
    this.#requests = this.#requests.then(async () => {
      this.#keep(await this.#api.postSignedIn("/api/server/update", {}, SServerBody));
    });
  }

  #keep(result: TApiResult<TServerBody>) {
    if (result.kind !== "success") {
      return;
    }

    if (result.value.canUpdate && result.value.commit !== undefined) {
      this.#server.value = { commit: result.value.commit, update: result.value.update };
    } else {
      this.#server.value = undefined;
    }
  }
}
