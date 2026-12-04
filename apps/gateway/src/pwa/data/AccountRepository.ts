import type { TOption } from "@bellaclaw/shared";
import type {
  TLinkLoginRequest,
  TLinkRequest,
  TLoginRequest,
  TRegisterRequest,
} from "../../api-types";
import type {
  TAccountError,
  TLinkStatusResult,
  TLoginLink,
  TLoginLinkProblem,
  TPendingLink,
  TSession,
} from "../model/Account";
import type { SessionStore } from "./local/SessionStore";
import { SAccountBody, SLinkCheckBody, SOkBody } from "./remote/ApiBodies";
import type { ApiClient } from "./remote/ApiClient";
import type { TApiResult } from "./remote/ApiResult";
import { parseLoginLink } from "./ServerUrls";
import { MutableState } from "./State";

const UNAUTHORIZED = 401;
const RESTORE_FIRST_DELAY_MS = 1_000;
const RESTORE_MAX_DELAY_MS = 30_000;

export type TAccountRepositoryOptions = {
  api: ApiClient;
  sessionStore: SessionStore;
  // the page's own origin, which is the server: a login link must name it
  origin: string;
  // empties what the app stored in the browser, then, with shouldReload, loads the page again
  clearSiteData: (shouldReload: boolean) => Promise<void>;
  // waits before asking again who is signed in
  sleep?: (ms: number) => Promise<void>;
};

// The account on the page's own server: the session, sign-in, sign-out and login links. Each
// async call answers undefined on success or why it failed.
export class AccountRepository {
  readonly #api: ApiClient;
  readonly #sessionStore: SessionStore;
  readonly #origin: string;
  readonly #clearSiteData: (shouldReload: boolean) => Promise<void>;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #pending = new MutableState<TOption<TPendingLink>>(undefined);

  // a link of an http:// server only on a page served over http, as in development
  readonly #allowCleartext: boolean;

  readonly session: SessionStore["session"];
  readonly isSessionKnown: SessionStore["isKnown"];

  // the last ask of who is signed in got no usable answer; it is asked again
  readonly isServerUnreachable = new MutableState(false);

  // The login link the user opened or pasted, until they dismiss it or it starts a session. Kept in
  // memory only. One link at a time: a link that arrives while one waits is dropped.
  readonly pendingLink: MutableState<TOption<TPendingLink>> = this.#pending;

  constructor(options: TAccountRepositoryOptions) {
    this.#api = options.api;
    this.#sessionStore = options.sessionStore;
    this.#origin = options.origin;
    this.#clearSiteData = options.clearSiteData;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#allowCleartext = options.origin.startsWith("http:");
    this.session = options.sessionStore.session;
    this.isSessionKnown = options.sessionStore.isKnown;
    // A session that ends, by a sign-out or the server's 401, leaves nothing of it in memory: the
    // page empties what it stored and loads again. A page that loads signed out has no session to
    // end, so this does not loop. A login link that waits keeps the page, so its screen goes on to
    // the signed-out choices
    let held = options.sessionStore.session.value;
    options.sessionStore.session.subscribe(() => {
      const session = options.sessionStore.session.value;

      if (held !== undefined && session === undefined) {
        void this.#clearSiteData(this.#pending.value === undefined);
      }

      held = session;
    });
  }

  get origin(): string {
    return this.#origin;
  }

  // Asks the server who is signed in. No answer, or one outside 200 and 401, asks again after 1 s,
  // doubling to 30 s, so the app opens on the right graph once the server answers.
  async restore() {
    let delay = RESTORE_FIRST_DELAY_MS;

    while (true) {
      const me = await this.#api.get("/api/me", SAccountBody);

      if (me.kind === "success") {
        this.isServerUnreachable.value = false;
        this.#sessionStore.save({
          username: me.value.username,
          vapidPublicKey: me.value.vapidPublicKey,
        });
        return;
      }

      if (me.kind === "apiError" && me.status === UNAUTHORIZED) {
        this.isServerUnreachable.value = false;
        this.#sessionStore.none();
        return;
      }

      this.isServerUnreachable.value = true;
      await this.#sleep(delay);
      delay = Math.min(delay * 2, RESTORE_MAX_DELAY_MS);
    }
  }

  // Holds the link of the !app page, whose token was in the address, for confirmation; nothing is
  // sent. Without a token the link waits as unusable, so the confirmation can say why.
  openAppLink(token: TOption<string>) {
    if (token === undefined || token.trim() === "") {
      this.#hold({ kind: "unusable", problem: { kind: "incomplete" } });
      return;
    }

    this.#hold({ kind: "usable", link: { serverUrl: this.#origin, token }, fromAppPage: true });
  }

  // Holds the pasted code text for confirmation when it is a usable link of this server; nothing is
  // sent. Answers why it is not.
  openCode(text: string): TOption<TLoginLinkProblem> {
    const check = parseLoginLink(text, this.#allowCleartext);

    if (check.kind === "invalid") {
      return check.problem;
    }

    if (check.link.serverUrl !== this.#origin) {
      return { kind: "otherServer" };
    }

    this.#hold({ kind: "usable", link: check.link, fromAppPage: false });

    return undefined;
  }

  // drops link if it is the one waiting
  dismissLink(link: TPendingLink) {
    if (this.#pending.value === link) {
      this.#pending.value = undefined;
    }
  }

  async signIn(username: string, password: string): Promise<TOption<TAccountError>> {
    const body: TLoginRequest = { username, password };

    return this.#startSession(await this.#api.post("/api/login", body, SAccountBody));
  }

  async register(
    username: string,
    password: string,
    activationCode: string,
  ): Promise<TOption<TAccountError>> {
    const body: TRegisterRequest = { username, password, activationCode };

    return this.#startSession(await this.#api.post("/api/register", body, SAccountBody));
  }

  // asks the server what link is; sends its token, so only once the user continued
  async linkStatus(link: TLoginLink): Promise<TLinkStatusResult> {
    const body: TLinkRequest = { token: link.token };
    const result = await this.#api.post("/api/link/check", body, SLinkCheckBody);

    if (result.kind !== "success") {
      return { kind: "failed", error: failureOf(result) };
    }

    if (!result.value.valid) {
      return { kind: "known", status: { kind: "invalid" } };
    }

    const { chatKey, username } = result.value;

    // `signal:+48123456789` reads `Signal +48123456789`
    const spaced = chatKey.replace(":", " ");
    const chat = spaced.charAt(0).toUpperCase() + spaced.slice(1);

    if (username !== undefined) {
      return { kind: "known", status: { kind: "linked", chat, username } };
    }

    return { kind: "known", status: { kind: "unlinked", chat } };
  }

  // signs in to the account link's chat belongs to
  async signInWithLink(link: TLoginLink): Promise<TOption<TAccountError>> {
    const body: TLinkLoginRequest = { token: link.token };

    return this.#startSession(await this.#api.post("/api/link/login", body, SAccountBody), link);
  }

  // creates an account and links link's chat to it
  async registerWithLink(
    link: TLoginLink,
    username: string,
    password: string,
  ): Promise<TOption<TAccountError>> {
    const body: TRegisterRequest = { username, password, token: link.token };

    return this.#startSession(await this.#api.post("/api/register", body, SAccountBody), link);
  }

  // signs in to an existing account and links link's chat to it
  async signInAndLink(
    link: TLoginLink,
    username: string,
    password: string,
  ): Promise<TOption<TAccountError>> {
    const body: TLoginRequest = { username, password, token: link.token };

    return this.#startSession(await this.#api.post("/api/login", body, SAccountBody), link);
  }

  // links link's chat to the signed-in account; the link stays pending until dismissed
  async linkToAccount(link: TLoginLink): Promise<TOption<TAccountError>> {
    const body: TLinkRequest = { token: link.token };

    return toError(await this.#api.postSignedIn("/api/link", body, SAccountBody));
  }

  // Ends the session on the server, then here, which empties what the app stored. A 401 ends it
  // here too; any other failure keeps it.
  async signOut(): Promise<TOption<TAccountError>> {
    const session: TOption<TSession> = this.#sessionStore.session.value;

    if (session === undefined) {
      return undefined;
    }

    const result = await this.#api.postSignedIn("/api/logout", {}, SOkBody);

    if (result.kind === "success") {
      this.#sessionStore.end(session);
    }

    return toError(result);
  }

  // a session started with link drops it, if it still waits
  #startSession(
    result: TApiResult<{ username: string; vapidPublicKey?: string }>,
    link?: TLoginLink,
  ): TOption<TAccountError> {
    if (result.kind === "success") {
      this.#sessionStore.save({
        username: result.value.username,
        vapidPublicKey: result.value.vapidPublicKey,
      });
      const pending = this.#pending.value;

      if (link !== undefined && pending?.kind === "usable" && pending.link === link) {
        this.#pending.value = undefined;
      }
    }

    return toError(result);
  }

  #hold(link: TPendingLink) {
    if (this.#pending.value === undefined) {
      this.#pending.value = link;
    }
  }
}

function toError(result: TApiResult<unknown>): TOption<TAccountError> {
  if (result.kind === "success") {
    return undefined;
  }

  return failureOf(result);
}

// why a request that did not succeed failed
export function failureOf(
  result: Exclude<TApiResult<unknown>, { kind: "success" }>,
): TAccountError {
  if (result.kind === "apiError") {
    return { kind: "server", status: result.status, message: result.message };
  }

  return { kind: "network" };
}
