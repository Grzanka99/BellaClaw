import type { TOption } from "@bellaclaw/shared";
import type { TAccountError } from "./Account";

// A new message, as a push brings it, in conversation conversationKey. kind is the conversation's
// kind as the list names it (`bella`, else a plain chat). text is the row's
// text, cut short when the whole push would be over the server's push size limit
export type TAppPush = {
  conversationKey: string;
  kind: string;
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

// Why turning notifications on failed: the server refused the registration or could not be
// reached; browser: the browser refused to subscribe, message is its error's text
export type TPushError = TAccountError | { kind: "browser"; message: string };
