import type { TOption } from "@bellaclaw/shared";
import type { InstallStore } from "../../data/local/InstallStore";
import type { PushRepository } from "../../data/push/PushRepository";
import { derived, MutableState, type TState } from "../../data/State";
import { EPushState, type TPushError } from "../../model/Push";

// isShown: the ask to turn notifications on shows in the chat; error: why its Turn on failed;
// isSheetShown: its Turn on opened the Add to Home Screen steps
export type TNotificationAskUiState = {
  isShown: boolean;
  error: TOption<TPushError>;
  isSheetShown: boolean;
};

// The soft ask before the browser's prompt, so a "no" is not for good: shown after a reply arrived
// on this page, never on its first load, while notifications are off and the browser never asked,
// or turning them on failed: then it stays, with why, and Turn on tries again.
// On iPhone outside the Home Screen, where push needs the installed app, Turn on shows the Add to
// Home Screen steps instead of the prompt. Not now hides it for good; Settings still turns
// notifications on.
export class NotificationAskState {
  readonly #push: PushRepository;
  readonly #store: InstallStore;
  readonly #dismissed: MutableState<boolean>;
  readonly #sheet = new MutableState(false);
  readonly uiState: TState<TNotificationAskUiState>;

  // hasNewReply: a reply arrived after the first chat list this page read
  constructor(push: PushRepository, store: InstallStore, hasNewReply: TState<boolean>) {
    this.#push = push;
    this.#store = store;
    this.#dismissed = new MutableState(store.isNotificationAskDismissed);
    this.uiState = derived(
      [
        push.state,
        push.permission,
        push.registrationError,
        hasNewReply,
        this.#dismissed,
        this.#sheet,
      ],
      () => {
        const state = push.state.value;
        const error = push.registrationError.value;
        const canAsk =
          state === EPushState.HomeScreen ||
          (state === EPushState.Off &&
            (push.permission.value === "default" || error !== undefined));

        return {
          isShown: canAsk && hasNewReply.value && !this.#dismissed.value,
          error,
          isSheetShown: this.#sheet.value,
        };
      },
    );
  }

  // from the tap on Turn on
  turnOn() {
    if (this.#push.state.value === EPushState.HomeScreen) {
      this.#sheet.value = true;
      return;
    }

    void this.#push.turnOn();
  }

  notNow() {
    this.#store.dismissNotificationAsk();
    this.#dismissed.value = true;
  }

  closeSheet() {
    this.#sheet.value = false;
  }
}
