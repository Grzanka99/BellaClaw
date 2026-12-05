import type { TOption } from "@bellaclaw/shared";
import type { AccountRepository } from "../../data/AccountRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TAccountError } from "../../model/Account";

export type TRegisterUiState = {
  username: string;
  password: string;
  activationCode: string;
  isLoading: boolean;
  error: TOption<TAccountError>;
  canRegister: boolean;
};

type TRequest = { isLoading: boolean; error: TOption<TAccountError> };

const IDLE: TRequest = { isLoading: false, error: undefined };

// Creates an account with the server's activation code. Everything lives in memory.
export class RegisterState {
  readonly #accounts: AccountRepository;
  readonly #username = new MutableState("");
  readonly #password = new MutableState("");
  readonly #activationCode = new MutableState("");
  readonly #request = new MutableState<TRequest>(IDLE);
  readonly uiState: TState<TRegisterUiState>;

  constructor(accounts: AccountRepository) {
    this.#accounts = accounts;
    this.uiState = derived(
      [this.#username, this.#password, this.#activationCode, this.#request],
      () => {
        const request = this.#request.value;
        const username = this.#username.value;
        const password = this.#password.value;
        const activationCode = this.#activationCode.value;

        return {
          username,
          password,
          activationCode,
          ...request,
          canRegister:
            !request.isLoading &&
            username.trim() !== "" &&
            password !== "" &&
            activationCode.trim() !== "",
        };
      },
    );
  }

  onUsernameChange(text: string) {
    this.#username.value = text;
    this.#request.value = IDLE;
  }

  onPasswordChange(text: string) {
    this.#password.value = text;
    this.#request.value = IDLE;
  }

  onActivationCodeChange(text: string) {
    this.#activationCode.value = text;
    this.#request.value = IDLE;
  }

  // a success starts the session, which replaces the sign-in screens
  async register() {
    if (!this.uiState.value.canRegister) {
      return;
    }

    this.#request.value = { isLoading: true, error: undefined };
    const error = await this.#accounts.register(
      this.#username.value.trim(),
      this.#password.value,
      this.#activationCode.value.trim(),
    );
    this.#request.value = { isLoading: false, error };
  }
}
