import type { TOption } from "@bellaclaw/shared";

// The signed-in account. In memory only: the session itself is the HttpOnly cookie, which no script
// reads. vapidPublicKey: the server's key for a push subscription, base64url; undefined while the
// server sends no Web Push
export type TSession = { username: string; vapidPublicKey?: string };

// why a server address is refused
export enum EServerUrlProblem {
  // not an absolute http(s) address, or one with credentials, a query or a fragment
  Invalid = "invalid",
  // http:// on a page that is not served over http
  Cleartext = "cleartext",
}

// a bellaclaw://login link from a chat: the server it names and its one-use token
export type TLoginLink = { serverUrl: string; token: string };

// otherServer: a usable link of another server than the page's own
export type TLoginLinkProblem =
  | { kind: "notALoginLink" }
  | { kind: "incomplete" }
  | { kind: "badServer"; problem: EServerUrlProblem }
  | { kind: "otherServer" };

// A login link waiting for the user's confirmation: one that parsed, or why it did not.
// fromAppPage: opened from the !app page (/app?token=…), which also offers the Android app
export type TPendingLink =
  | { kind: "usable"; link: TLoginLink; fromAppPage: boolean }
  | { kind: "unusable"; problem: TLoginLinkProblem };

// What the server says a login link is. chat: the link's chat as its channel and address, e.g.
// `Signal +48123456789`
export type TLinkStatus =
  | { kind: "invalid" }
  | { kind: "linked"; chat: string; username: string }
  | { kind: "unlinked"; chat: string };

export type TLinkStatusResult =
  | { kind: "known"; status: TLinkStatus }
  | { kind: "failed"; error: TAccountError };

// Why an account request failed. server: the server refused it; message is its `error` text,
// undefined when the answer had none. network: the server could not be reached
export type TAccountError =
  | { kind: "server"; status: number; message: TOption<string> }
  | { kind: "network" };
