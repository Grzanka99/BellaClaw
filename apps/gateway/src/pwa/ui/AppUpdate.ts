import type { TOption } from "@bellaclaw/shared";
import { MutableState } from "../data/State";

// A new version of the app waits: the service worker of a newer build installed while this page
// runs on the old one. The page offers a reload instead of swapping under the user.
export class AppUpdate {
  readonly isReady = new MutableState(false);
  #waiting: TOption<ServiceWorker>;
  #reloading = false;

  // follows registration's workers; the first install is no update, as no worker controls the page
  watch(registration: ServiceWorkerRegistration) {
    const check = () => {
      if (registration.waiting !== null && navigator.serviceWorker.controller !== null) {
        this.#waiting = registration.waiting;
        this.isReady.value = true;
      }
    };

    check();
    registration.addEventListener("updatefound", () => {
      registration.installing?.addEventListener("statechange", check);
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (this.#reloading) {
        location.reload();
      }
    });
  }

  // the waiting worker takes over, and the page loads again on it
  reload() {
    this.#reloading = true;
    this.#waiting?.postMessage("skipWaiting");
  }
}
