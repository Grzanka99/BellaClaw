import type { TOption } from "@bellaclaw/shared";
import { EPushStep, type TPushError, type TPushSubscription } from "../../model/Push";
import { webStrings } from "../../webStrings";

// a subscription, or the step that failed and why
export type TSubscribeResult =
  | { kind: "subscribed"; subscription: TPushSubscription }
  | { kind: "failed"; error: TPushError };

// Where the browser's push subscription comes from, and its notifications
export type TPushSubscriptions = {
  // the site's notification permission; undefined where this browser has no push
  permission(): Promise<TOption<NotificationPermission>>;
  // the browser's prompt; it shows only while a tap is being handled
  requestPermission(): Promise<NotificationPermission>;
  // the current subscription; undefined when there is none
  current(): Promise<TOption<TPushSubscription>>;
  // a subscription to the server's VAPID public key
  subscribe(vapidPublicKey: string): Promise<TSubscribeResult>;
  unsubscribe(): Promise<void>;
  // closes the shown notifications of chatIds; every one without chatIds
  closeNotifications(chatIds?: string[]): Promise<void>;
};

// base64url of bytes, without padding
export function base64Url(bytes: ArrayBuffer): string {
  let binary = "";

  for (const byte of new Uint8Array(bytes)) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

// subscription as the server registers it; undefined when the browser gave no keys
export function subscriptionOf(subscription: PushSubscription): TOption<TPushSubscription> {
  const publicKey = subscription.getKey("p256dh");
  const authSecret = subscription.getKey("auth");
  const applicationServerKey = subscription.options.applicationServerKey;

  if (publicKey === null || authSecret === null || applicationServerKey === null) {
    return undefined;
  }

  return {
    endpoint: subscription.endpoint,
    publicKey: base64Url(publicKey),
    authSecret: base64Url(authSecret),
    applicationServerKey: base64Url(applicationServerKey),
  };
}

// the body of PUT /api/device for subscription
export function deviceBody(subscription: TPushSubscription) {
  const { endpoint, publicKey, authSecret } = subscription;

  return { endpoint, publicKey, authSecret };
}

// The browser's Push API, through the page's service worker
export class BrowserPushSubscriptions implements TPushSubscriptions {
  // NOTE: the Permissions API, which answers asynchronously: a Home Screen app on iPhone asks the
  // push daemon for Notification.permission, which can hold the page's start for seconds
  async permission(): Promise<TOption<NotificationPermission>> {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      return undefined;
    }

    const status = await navigator.permissions.query({ name: "notifications" });

    if (status.state === "prompt") {
      return "default";
    }

    return status.state;
  }

  requestPermission(): Promise<NotificationPermission> {
    return Notification.requestPermission();
  }

  async current(): Promise<TOption<TPushSubscription>> {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();

    if (subscription === null) {
      return undefined;
    }

    return subscriptionOf(subscription);
  }

  // NOTE: not navigator.serviceWorker.ready, which waits for good when no worker activates
  async subscribe(vapidPublicKey: string): Promise<TSubscribeResult> {
    const registration = await navigator.serviceWorker.getRegistration();

    if (registration === undefined) {
      return {
        kind: "failed",
        error: { step: EPushStep.ServiceWorker, message: webStrings.notifications_no_worker },
      };
    }

    if (registration.active === null) {
      return {
        kind: "failed",
        error: { step: EPushStep.ServiceWorker, message: webStrings.notifications_worker_inactive },
      };
    }

    let subscription: PushSubscription;

    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: fromBase64Url(vapidPublicKey),
      });
    } catch (error) {
      return { kind: "failed", error: { step: EPushStep.Subscribe, message: String(error) } };
    }

    const subscribed = subscriptionOf(subscription);

    if (subscribed === undefined) {
      return {
        kind: "failed",
        error: { step: EPushStep.Subscribe, message: webStrings.notifications_no_keys },
      };
    }

    return { kind: "subscribed", subscription: subscribed };
  }

  // NOTE: these two look the worker up without waiting for it: sign-out's Clear-Site-Data may have
  // unregistered it, and its subscription with it
  async unsubscribe() {
    const registration = await navigator.serviceWorker.getRegistration();
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
  }

  async closeNotifications(chatIds?: string[]) {
    const registration = await navigator.serviceWorker.getRegistration();

    for (const notification of (await registration?.getNotifications()) ?? []) {
      if (chatIds === undefined || chatIds.includes(notification.tag)) {
        notification.close();
      }
    }
  }
}
