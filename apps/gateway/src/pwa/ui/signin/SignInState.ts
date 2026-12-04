import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../../data/AccountRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TAccountError, TLoginLinkProblem } from "../../model/Account";

export type TSignInUiState = {
  username: string;
  password: string;
  code: string;
  isLoading: boolean;
  error: TOption<TAccountError>;
  codeProblem: TOption<TLoginLinkProblem>;
  canSignIn: boolean;
  canUseCode: boolean;
};

type TRequest = {
  isLoading: boolean;
  error: TOption<TAccountError>;
  codeProblem: TOption<TLoginLinkProblem>;
};

const IDLE: TRequest = { isLoading: false, error: undefined, codeProblem: undefined };

// Signs in with a password, or hands a pasted login code to the link confirmation. The server is
// the page's own, so there is no server field. Everything lives in memory.
export class SignInState {
  readonly #accounts: AccountRepository;
  readonly #username = new MutableState("");
  readonly #password = new MutableState("");
  readonly #code = new MutableState("");
  readonly #request = new MutableState<TRequest>(IDLE);
  readonly uiState: TState<TSignInUiState>;

  constructor(accounts: AccountRepository) {
    this.#accounts = accounts;
    this.uiState = derived([this.#username, this.#password, this.#code, this.#request], () => {
      const request = this.#request.value;
      const username = this.#username.value;
      const password = this.#password.value;
      const code = this.#code.value;

      return {
        username,
        password,
        code,
        ...request,
        canSignIn: !request.isLoading && username.trim() !== "" && password !== "",
        canUseCode: !request.isLoading && code.trim() !== "",
      };
    });
  }

  onUsernameChange(text: string) {
    this.#username.value = text;
    this.#request.update((request) => ({ ...request, error: undefined }));
  }

  onPasswordChange(text: string) {
    this.#password.value = text;
    this.#request.update((request) => ({ ...request, error: undefined }));
  }

  onCodeChange(text: string) {
    this.#code.value = text;
    this.#request.update((request) => ({ ...request, codeProblem: undefined }));
  }

  // a success starts the session, which replaces the sign-in screens
  async signIn() {
    if (!this.uiState.value.canSignIn) {
      return;
    }

    this.#request.value = { ...IDLE, isLoading: true };
    const error = await this.#accounts.signIn(this.#username.value.trim(), this.#password.value);
    this.#request.value = { ...IDLE, error };
  }

  // holds a valid code for the link confirmation, which opens on its own; nothing is sent here
  useCode() {
    if (!this.uiState.value.canUseCode) {
      return;
    }

    const problem = this.#accounts.openCode(this.#code.value);

    if (problem === undefined) {
      this.#code.value = "";
    }

    this.#request.update((request) => ({ ...request, codeProblem: problem }));
  }
}
