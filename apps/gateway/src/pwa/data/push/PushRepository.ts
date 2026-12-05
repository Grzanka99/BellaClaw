import type { TOption } from "@bellaclaw/shared";
import type { TSession } from "../../model/Account";
import { EPushState, EPushStep, type TPushError, type TPushSubscription } from "../../model/Push";
import { webStrings } from "../../webStrings";
import { failureOf } from "../AccountRepository";
import { SOkBody } from "../remote/ApiBodies";
import type { ApiClient } from "../remote/ApiClient";
import { derived, MutableState, type TState } from "../State";
import { deviceBody, type TPushSubscriptions, type TSubscribeResult } from "./PushSubscriptions";

const BAD_REQUEST = 400;
// how long a subscribe may take: a browser whose push service is down never answers
const SUBSCRIBE_TIMEOUT_MS = 15_000;

export type TPushRepositoryOptions = {
  api: ApiClient;
  session: TState<TOption<TSession>>;
  subscriptions: TPushSubscriptions;
  // Safari on iPhone, not opened from the Home Screen
  isHomeScreenMissing: boolean;
  // whether the page shows
  foreground: TState<boolean>;
  // the chats whose screen is open
  openChats: TState<string[]>;
};

// Push for the signed-in account. The browser's subscription registers (PUT /api/device) whenever
// a session starts (sign-in, or a page load with a session), as the Android app's FCM token does;
// one made with another VAPID key than the server's is replaced first. Only a tap turns
// notifications on (the browser prompts only then), and Settings turns them off. A failed step of
// turning them on leaves notifications off with the step and its error, until a tap or the next
// session start tries again; one the server refuses (an endpoint it does not send to) unsubscribes, and push is
// unavailable here. A chat whose screen shows loses its
// notification.
export class PushRepository {
  readonly #api: ApiClient;
  readonly #session: TState<TOption<TSession>>;
  readonly #subscriptions: TPushSubscriptions;
  readonly #subscribed = new MutableState(false);
  readonly #refused = new MutableState(false);
  #isBusy = false;

  // why the last subscription or registration failed; undefined once one succeeded
  readonly registrationError = new MutableState<TOption<TPushError>>(undefined);

  // the site's notification permission, read without holding the start and again whenever the page
  // shows; undefined until read, and where the browser has no push
  readonly permission: MutableState<TOption<NotificationPermission>>;
  readonly state: TState<EPushState>;

  constructor(options: TPushRepositoryOptions) {
    this.#api = options.api;
    this.#session = options.session;
    this.#subscriptions = options.subscriptions;
    this.permission = new MutableState<TOption<NotificationPermission>>(undefined);
    void this.#readPermission();
    this.state = derived(
      [options.session, this.permission, this.#subscribed, this.#refused],
      () => {
        const permission = this.permission.value;

        if (options.isHomeScreenMissing) {
          return EPushState.HomeScreen;
        }

        if (
          permission === undefined ||
          options.session.value?.vapidPublicKey === undefined ||
          this.#refused.value
        ) {
          return EPushState.Unavailable;
        }

        if (permission === "denied") {
          return EPushState.Blocked;
        }

        if (permission === "granted" && this.#subscribed.value) {
          return EPushState.On;
        }

        return EPushState.Off;
      },
    );

    let held = options.session.value;
    options.session.subscribe(() => {
      const session = options.session.value;

      if (session !== undefined && session !== held) {
        void this.#start(session);
      }

      held = session;
    });

    const closeOnScreen = () => {
      if (options.foreground.value && options.openChats.value.length > 0) {
        void this.#subscriptions.closeNotifications(options.openChats.value);
      }
    };
    // NOTE: the open chats' listeners also hear every other chat change
    let shown = options.openChats.value;
    options.openChats.subscribe(() => {
      if (options.openChats.value !== shown) {
        shown = options.openChats.value;
        closeOnScreen();
      }
    });
    options.foreground.subscribe(() => {
      void this.#readPermission();
      closeOnScreen();
    });
  }

  // From a tap: asks the browser's permission, subscribes and registers the subscription
  async turnOn() {
    const vapidPublicKey = this.#session.value?.vapidPublicKey;

    if (this.#isBusy || vapidPublicKey === undefined) {
      return;
    }

    this.#isBusy = true;

    try {
      let permission: NotificationPermission;

      // NOTE: first, while the tap is still being handled: Safari prompts only then
      try {
        permission = await this.#subscriptions.requestPermission();
      } catch (error) {
        this.registrationError.value = { step: EPushStep.Permission, message: String(error) };
        return;
      }

      this.permission.value = permission;

      if (permission !== "granted") {
        return;
      }

      const subscription = await this.#subscribe(vapidPublicKey);

      if (subscription !== undefined) {
        await this.#register(subscription);
      }
    } finally {
      this.#isBusy = false;
    }
  }

  // unsubscribes, then unregisters the session's device, so the main channel is the linked chat
  // again; a failed unregister is left to the push service, which then refuses the endpoint
  async turnOff() {
    if (this.#isBusy) {
      return;
    }

    this.#isBusy = true;

    try {
      await this.#subscriptions.unsubscribe();
      this.#subscribed.value = false;
      await this.#api.deleteSignedIn("/api/device", SOkBody);
    } finally {
      this.#isBusy = false;
    }
  }

  async #readPermission() {
    this.permission.value = await this.#subscriptions.permission();
  }

  async #start(session: TSession) {
    const vapidPublicKey = session.vapidPublicKey;

    if (vapidPublicKey === undefined || (await this.#subscriptions.permission()) !== "granted") {
      return;
    }

    let subscription = await this.#subscriptions.current();

    if (subscription !== undefined && subscription.applicationServerKey !== vapidPublicKey) {
      await this.#subscriptions.unsubscribe();
      subscription = await this.#subscribe(vapidPublicKey);
    }

    if (subscription === undefined || this.#session.value !== session) {
      return;
    }

    await this.#register(subscription);
  }

  // the browser's subscription; undefined, with why, when it failed or gave no answer in time. A
  // subscription that arrives late is registered by the next session start, which finds it
  async #subscribe(vapidPublicKey: string): Promise<TOption<TPushSubscription>> {
    let timer: TOption<ReturnType<typeof setTimeout>>;
    const timeout = new Promise<TSubscribeResult>((resolve) => {
      timer = setTimeout(() => {
        resolve({
          kind: "failed",
          error: { step: EPushStep.Subscribe, message: webStrings.notifications_no_answer },
        });
      }, SUBSCRIBE_TIMEOUT_MS);
    });
    const result = await Promise.race([this.#subscriptions.subscribe(vapidPublicKey), timeout]);
    clearTimeout(timer);

    if (result.kind === "failed") {
      this.registrationError.value = result.error;
      return undefined;
    }

    return result.subscription;
  }

  async #register(subscription: TPushSubscription) {
    const result = await this.#api.putSignedIn("/api/device", deviceBody(subscription), SOkBody);

    if (result.kind === "success") {
      this.#subscribed.value = true;
      this.registrationError.value = undefined;
    } else if (result.kind === "apiError" && result.status === BAD_REQUEST) {
      await this.#subscriptions.unsubscribe();
      this.#refused.value = true;
    } else {
      this.registrationError.value = { step: EPushStep.Register, error: failureOf(result) };
    }
  }
}
