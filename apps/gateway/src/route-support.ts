// What the gateway's routes share: the session cookie, the request body and the answers of the
// assistant, and the session middleware.
import { createLogger, type TOption } from "@bellaclaw/shared";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { CookieOptions } from "hono/utils/cookie";
import { z } from "zod";
import { ACCOUNT_HEADER } from "./account-header";
import {
  type AccountStore,
  PWA_SESSION_TTL_MS,
  SESSION_TTL_MS,
  type TAccount,
  type TSessionKind,
} from "./account-store";
import type { TApiError, TLinkedChat, TMeResponse } from "./api-types";
import type { TChatReader } from "./chat-reader";
import type { TInternalApi, TInternalApiResult } from "./internal-api";
import type { TLiveStream } from "./live-stream";

export const SESSION_COOKIE = "bellaclaw_dashboard_session";
// the PWA's app session
export const PWA_COOKIE = "__Host-bellaclaw_app";
// on a request that starts a session, "app" asks for a bearer token instead of the cookie, and
// "pwa" for an app session in the PWA's cookie
export const CLIENT_HEADER = "X-BellaClaw-Client";

export const SESSION_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "Lax",
  path: "/",
  maxAge: SESSION_TTL_MS / 1000,
};

export const PWA_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "Strict",
  path: "/",
  maxAge: PWA_SESSION_TTL_MS / 1000,
};
// every body but an image upload is a small JSON object
export const MAX_JSON_BODY_BYTES = 65_536;
export const LINKED_ELSEWHERE = "This chat is linked to another account";
export const OTHER_ACCOUNT = "You are signed in to another account now";
export const WRONG_CREDENTIALS = "Wrong username or password";

const logger = createLogger("GATEWAY");

export const SNewPassword = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(256, "Password must be at most 256 characters");

export type TGatewayConfig = {
  // the origin of BELLACLAW_GATEWAY_PUBLIC_URL
  publicOrigin: string;
  // BELLACLAW_GATEWAY_SECRET, trimmed
  secret: string;
};

export type TGatewayDependencies = {
  config: TGatewayConfig;
  store: AccountStore;
  reader: TChatReader;
  internalApi: TInternalApi;
  liveStream: TLiveStream;
  // answers /dashboard, its assets and /link with the dashboard: its page, or one of its assets
  serveDashboard: (request: Request) => Promise<Response>;
  // answers every other path outside /api with the PWA: its page, assets, icons, fonts, manifest
  // or service worker
  servePwa: (request: Request) => Promise<Response>;
};

export type TEnv = { Variables: { account: TAccount } };

export async function parseBody<T>(request: Request, schema: z.ZodType<T>) {
  let body: unknown;

  try {
    const chunks: Uint8Array[] = [];
    let size = 0;

    // NOTE: read to the JSON limit whatever length the request declares: a chunked body declares
    // none
    if (request.body !== null) {
      const reader = request.body.getReader();
      let part = await reader.read();

      while (!part.done) {
        size += part.value.byteLength;

        if (size > MAX_JSON_BODY_BYTES) {
          await reader.cancel();
          throw new Error("Request body too large");
        }

        chunks.push(part.value);
        part = await reader.read();
      }
    }

    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    // no JSON fails the schema
  }

  return schema.safeParse(body);
}

export function invalidBody(error: z.ZodError): TApiError {
  return { error: error.issues[0]?.message ?? "Invalid request" };
}

// the token of an Authorization header of the Bearer scheme
export function bearerToken(c: Context): TOption<string> {
  return /^Bearer (\S+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
}

// NOTE: the kind of session that serves the request, and the kind a request that starts one gets.
// One carrier serves a request, never a mix: a bearer token or the client header "app" first, then
// the PWA's cookie under the client header "pwa", which every request of the PWA carries, then the
// dashboard's cookie. A cookie alone names no carrier, so a browser that holds both cookies still
// opens the dashboard as its own session. A browser sends neither header across sites without a
// preflight, which the gateway does not answer; the app never uses a cookie, so only bearer
// requests are exempt from the Origin rule.
export function sessionKind(c: Context): TSessionKind {
  if (bearerToken(c) !== undefined || c.req.header(CLIENT_HEADER) === "app") {
    return "bearer";
  }

  if (c.req.header(CLIENT_HEADER) === "pwa") {
    return "pwa";
  }

  return "cookie";
}

// the answer to a failed assistant request, passed on
export function apiFailed(
  c: Context,
  result: Exclude<TInternalApiResult<unknown>, { data: unknown }>,
) {
  return c.json<TApiError>({ error: result.error }, result.status);
}

// the assistant's answer, passed on
export function respond<T>(c: Context, result: TInternalApiResult<T>) {
  if ("error" in result) {
    return apiFailed(c, result);
  } else {
    return c.json(result.data);
  }
}

// The token of the app session that serves the request: the bearer token, or the PWA's cookie.
// Undefined for the web client
export function appSessionToken(c: Context): TOption<string> {
  const kind = sessionKind(c);

  if (kind === "bearer") {
    return bearerToken(c);
  }

  if (kind === "pwa") {
    return getCookie(c, PWA_COOKIE);
  }

  return undefined;
}

// The account answer: its name and linked chats, and to the PWA the assistant's VAPID public key,
// which a push subscription needs, while the assistant has Web Push on
export async function meResponse(
  c: Context,
  internalApi: TInternalApi,
  username: string,
  chats: TLinkedChat[],
): Promise<TMeResponse> {
  const response: TMeResponse = { username, chats };

  if (sessionKind(c) === "pwa") {
    const vapidPublicKey = await internalApi.getVapidPublicKey();

    if (vapidPublicKey !== undefined) {
      response.vapidPublicKey = vapidPublicKey;
    }
  }

  return response;
}

// the account's name and linked chats, which the assistant knows
export async function describeAccount(
  c: Context,
  internalApi: TInternalApi,
  account: TAccount,
): Promise<Response> {
  const result = await internalApi.getAccount(account.publicId);

  if ("error" in result) {
    return apiFailed(c, result);
  }

  return c.json(await meResponse(c, internalApi, account.username, result.data.links));
}

// NOTE: ends every PWA session that has expired, where the gateway meets one: a request with an
// expired cookie, and a new session. Each device is unregistered at the assistant first, so the
// main channel is back on the linked chat; while the assistant cannot do it, the session row
// stays for the next time
export async function endExpiredPwaSessions(store: AccountStore, internalApi: TInternalApi) {
  for (const { publicId, deviceId } of store.findExpiredPwaSessions(Date.now())) {
    const unregistered = await internalApi.unregisterDevice(publicId, deviceId);

    // 404: the assistant holds no device of this session
    if ("error" in unregistered && unregistered.status !== 404) {
      logger.error(`Device of an expired PWA session not removed: ${unregistered.error}`);
      return;
    }

    store.deleteAppSessionOfDevice(deviceId);
  }
}

// NOTE: an app request, the PWA's included, is served by its session alone, and names no account:
// the account header guards pages of the dashboard, which share one cookie. A cookie session, the
// PWA's or the dashboard's, slides.
export function createRequireSession(store: AccountStore, internalApi: TInternalApi) {
  return createMiddleware<TEnv>(async (c, next) => {
    const kind = sessionKind(c);

    if (kind === "bearer") {
      const bearer = bearerToken(c);
      let appAccount: TOption<TAccount>;

      if (bearer !== undefined) {
        appAccount = store.findAppSession(bearer);
      }

      if (appAccount === undefined) {
        return c.json<TApiError>({ error: "Unauthorized" }, 401);
      }

      c.set("account", appAccount);
      await next();
      return;
    }

    let cookie = SESSION_COOKIE;
    let cookieOptions = SESSION_COOKIE_OPTIONS;

    if (kind === "pwa") {
      cookie = PWA_COOKIE;
      cookieOptions = PWA_COOKIE_OPTIONS;
    }

    const token = getCookie(c, cookie);
    let account: TOption<TAccount>;

    if (token !== undefined && kind === "pwa") {
      account = store.touchPwaSession(token, Date.now());
    } else if (token !== undefined) {
      account = store.touchSession(token, Date.now());
    }

    if (token !== undefined && account === undefined && kind === "pwa") {
      await endExpiredPwaSessions(store, internalApi);
    }

    if (token === undefined || account === undefined) {
      return c.json<TApiError>({ error: "Unauthorized" }, 401);
    }

    // a page names the account it shows; a session of another account is refused for it
    const shownAccount = c.req.header(ACCOUNT_HEADER);

    if (kind === "cookie" && shownAccount !== undefined && shownAccount !== account.username) {
      return c.json<TApiError>({ error: OTHER_ACCOUNT, code: "otherAccount" }, 409);
    }

    // the session slides: the cookie lives as long as its row
    setCookie(c, cookie, token, cookieOptions);
    c.set("account", account);
    await next();
  });
}
