import type { TOption } from "@bellaclaw/shared";
import type { TAccountError } from "./Account";

// A new message, as a push brings it, in conversation conversationKey. kind is the conversation's
// kind as the list names it (`bella`, `plain` or `agent`); title its title as the list has it, a
// bot's name or a plain chat's title, undefined while there is none. text is the row's text, cut
// short when the whole push would be over the server's push size limit
export type TAppPush = {
  conversationKey: string;
  kind: string;
  title?: string;
  text: string;
};

// What a notification shows: its title and text, and the chat a tap opens, which also tags it, so
// a chat has one notification. chatId is undefined for a push that could not be read; its tap
// opens the app
export type TChatNotification = {
  title: string;
  text: string;
  chatId: TOption<string>;
};

// A browser's push subscription as the server registers it: its endpoint and RFC 8291 key
// material, base64url. applicationServerKey: the VAPID public key it was made with, base64url
export type TPushSubscription = {
  endpoint: string;
  publicKey: string;
  authSecret: string;
  applicationServerKey: string;
};

// Notifications in Settings. on: this browser is subscribed; off: it is not, and can be; blocked:
// the browser refuses notifications to the site; homeScreen: Safari on iPhone, where push exists
// only for the app on the Home Screen; unavailable: this browser has no push, or the server
// sends none
export enum EPushState {
  On = "on",
  Off = "off",
  Blocked = "blocked",
  HomeScreen = "homeScreen",
  Unavailable = "unavailable",
}

// The step of turning notifications on: finding the page's service worker, subscribing to the push
// service, and registering the subscription with the server
export enum EPushStep {
  ServiceWorker = "serviceWorker",
  Subscribe = "subscribe",
  Register = "register",
}

// Why turning notifications on failed, and at which step: the server's error for register, the
// browser's own words for the others
export type TPushError =
  | { step: EPushStep.Register; error: TAccountError }
  | { step: Exclude<EPushStep, EPushStep.Register>; message: string };
