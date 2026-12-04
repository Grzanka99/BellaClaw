import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../../data/AccountRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type {
  TAccountError,
  TLinkStatus,
  TLoginLink,
  TLoginLinkProblem,
  TPendingLink,
  TSession,
} from "../../model/Account";

// The Android app's package; its intent link opens the login link in that app only
const APP_PACKAGE = "one.scary.bellaclaw";

// The steps of the link confirmation.
export enum ELinkStep {
  // this screen's link no longer waits (dismissed or used)
  Missing = "missing",
  // the link could not be read; problem says why
  Unusable = "unusable",
  // shows the link's server and asks before its token is sent there
  Confirm = "confirm",
  // the server says the link expired or was used
  Invalid = "invalid",
  // signed out; the link's chat belongs to accountName: offers to sign in to it
  Linked = "linked",
  // signed out; the link's chat has no account: create one, or sign in to one, which connects it
  Unlinked = "unlinked",
  // signed in; the chat has no account: offers to connect it to the signed-in one
  Connect = "connect",
  // signed in; the chat belongs to the signed-in account already
  AlreadyConnected = "alreadyConnected",
  // signed in; the chat belongs to another account
  OtherAccount = "otherAccount",
  // the chat is connected to the signed-in account
  Connected = "connected",
}

// The !app page's offer of the Android app: its intent link and the deep link as a code to copy
export type TAppLinkOffer = { openLink: string; code: string };

export type TLinkUiState = {
  step: ELinkStep;
  serverUrl: string;
  problem: TOption<TLoginLinkProblem>;
  // once the server answered: the link's chat, e.g. `Signal +48123456789`
  chat: string;
  // Linked: the chat's account. Every other step past Confirm: the signed-in account
  accountName: string;
  // Unlinked: create an account (true) or sign in to one (false)
  createAccount: boolean;
  username: string;
  password: string;
  isLoading: boolean;
  error: TOption<TAccountError>;
  // a link of the !app page: what that page offers for the Android app
  appLink: TOption<TAppLinkOffer>;
  isMissing: boolean;
  canSubmitAccount: boolean;
};

// what happened with this screen's link
type TProgress = {
  status: TOption<TLinkStatus>;
  createAccount: boolean;
  username: string;
  password: string;
  isLoading: boolean;
  error: TOption<TAccountError>;
  connected: boolean;
};

const EMPTY: TLinkUiState = {
  step: ELinkStep.Missing,
  serverUrl: "",
  problem: undefined,
  chat: "",
  accountName: "",
  createAccount: true,
  username: "",
  password: "",
  isLoading: false,
  error: undefined,
  appLink: undefined,
  isMissing: true,
  canSubmitAccount: false,
};

// Confirms the login link that waits when this state is created, and only that one. Nothing is
// sent with its token before the user continues (check), and nothing signs in, registers or
// connects before the server named the link's chat.
export class LinkState {
  readonly #accounts: AccountRepository;
  readonly #link: TOption<TPendingLink>;
  readonly #usableLink: TOption<TLoginLink>;
  readonly #progress = new MutableState<TProgress>({
    status: undefined,
    createAccount: true,
    username: "",
    password: "",
    isLoading: false,
    error: undefined,
    connected: false,
  });
  readonly uiState: TState<TLinkUiState>;

  constructor(accounts: AccountRepository) {
    this.#accounts = accounts;
    this.#link = accounts.pendingLink.value;

    if (this.#link?.kind === "usable") {
      this.#usableLink = this.#link.link;
    }

    this.uiState = derived([accounts.pendingLink, accounts.session, this.#progress], () =>
      this.#state(accounts.pendingLink.value, accounts.session.value, this.#progress.value),
    );
  }

  // the user trusts the shown server, so the link is checked there
  async check() {
    if (this.uiState.value.step !== ELinkStep.Confirm) {
      return;
    }

    const link = this.#startRequest();

    if (link === undefined) {
      return;
    }

    const result = await this.#accounts.linkStatus(link);

    if (result.kind === "known") {
      this.#progress.update((progress) => ({
        ...progress,
        isLoading: false,
        status: result.status,
      }));
    } else {
      this.#progress.update((progress) => ({
        ...progress,
        isLoading: false,
        error: result.error,
      }));
    }
  }

  // signs in to the account the link's chat belongs to; a success drops the link, which closes
  // the screen
  async signInLinked() {
    if (this.uiState.value.step !== ELinkStep.Linked) {
      return;
    }

    const link = this.#startRequest();

    if (link !== undefined) {
      this.#finish(await this.#accounts.signInWithLink(link));
    }
  }

  onCreateAccountChange(createAccount: boolean) {
    this.#progress.update((progress) => ({ ...progress, createAccount, error: undefined }));
  }

  onUsernameChange(text: string) {
    this.#progress.update((progress) => ({ ...progress, username: text, error: undefined }));
  }

  onPasswordChange(text: string) {
    this.#progress.update((progress) => ({ ...progress, password: text, error: undefined }));
  }

  // for a chat with no account: creates one, or signs in to one; either connects the chat
  async submitAccount() {
    const state = this.uiState.value;

    if (state.step !== ELinkStep.Unlinked || !state.canSubmitAccount) {
      return;
    }

    const link = this.#startRequest();

    if (link === undefined) {
      return;
    }

    const { createAccount, password } = this.#progress.value;
    const username = this.#progress.value.username.trim();

    if (createAccount) {
      this.#finish(await this.#accounts.registerWithLink(link, username, password));
    } else {
      this.#finish(await this.#accounts.signInAndLink(link, username, password));
    }
  }

  // signed in: connects the link's chat to the account
  async connect() {
    if (this.uiState.value.step !== ELinkStep.Connect) {
      return;
    }

    const link = this.#startRequest();

    if (link === undefined) {
      return;
    }

    const error = await this.#accounts.linkToAccount(link);
    this.#progress.update((progress) => ({
      ...progress,
      isLoading: false,
      error,
      connected: error === undefined,
    }));
  }

  // drops this screen's link; the screen then closes
  dismiss() {
    if (this.#link !== undefined) {
      this.#accounts.dismissLink(this.#link);
    }
  }

  #state(
    pending: TOption<TPendingLink>,
    session: TOption<TSession>,
    progress: TProgress,
  ): TLinkUiState {
    if (pending === undefined || pending !== this.#link) {
      return EMPTY;
    }

    if (pending.kind === "unusable") {
      return { ...EMPTY, step: ELinkStep.Unusable, problem: pending.problem, isMissing: false };
    }

    return this.#usableState(pending, session, progress);
  }

  #usableState(
    pending: Extract<TPendingLink, { kind: "usable" }>,
    session: TOption<TSession>,
    progress: TProgress,
  ): TLinkUiState {
    let appLink: TOption<TAppLinkOffer>;

    if (pending.fromAppPage) {
      const query = `server=${encodeURIComponent(pending.link.serverUrl)}&token=${encodeURIComponent(pending.link.token)}`;
      appLink = {
        openLink: `intent://login?${query}#Intent;scheme=bellaclaw;package=${APP_PACKAGE};end`,
        code: `bellaclaw://login?${query}`,
      };
    }

    const base: TLinkUiState = {
      ...EMPTY,
      isMissing: false,
      serverUrl: pending.link.serverUrl,
      accountName: session?.username ?? "",
      createAccount: progress.createAccount,
      username: progress.username,
      password: progress.password,
      isLoading: progress.isLoading,
      error: progress.error,
      appLink,
      canSubmitAccount:
        !progress.isLoading && progress.username.trim() !== "" && progress.password !== "",
    };
    const status = progress.status;

    if (status === undefined) {
      return { ...base, step: ELinkStep.Confirm };
    }

    if (status.kind === "invalid") {
      return { ...base, step: ELinkStep.Invalid };
    }

    if (status.kind === "linked") {
      if (session === undefined) {
        return {
          ...base,
          step: ELinkStep.Linked,
          chat: status.chat,
          accountName: status.username,
        };
      }

      if (session.username === status.username) {
        return { ...base, step: ELinkStep.AlreadyConnected, chat: status.chat };
      }

      return { ...base, step: ELinkStep.OtherAccount, chat: status.chat };
    }

    if (session === undefined) {
      return { ...base, step: ELinkStep.Unlinked, chat: status.chat };
    }

    if (progress.connected) {
      return { ...base, step: ELinkStep.Connected, chat: status.chat };
    }

    return { ...base, step: ELinkStep.Connect, chat: status.chat };
  }

  // the link a request goes out for, marked loading; undefined while one runs
  #startRequest(): TOption<TLoginLink> {
    if (this.#progress.value.isLoading) {
      return undefined;
    }

    this.#progress.update((progress) => ({ ...progress, isLoading: true, error: undefined }));

    return this.#usableLink;
  }

  #finish(error: TOption<TAccountError>) {
    this.#progress.update((progress) => ({ ...progress, isLoading: false, error }));
  }
}
