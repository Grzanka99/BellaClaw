import type { TOption } from "@bellaclaw/shared";
import type { z } from "zod";
import type { TSession } from "../../model/Account";
import type { SessionStore } from "../local/SessionStore";
import { SErrorBody } from "./ApiBodies";
import type { TApiResult } from "./ApiResult";

export const CLIENT_HEADER = "X-BellaClaw-Client";
const UNAUTHORIZED = 401;

export type TFetch = (path: string, init: RequestInit) => Promise<Response>;

// The one client of the gateway's app API, on the page's own origin. Every request carries
// `X-BellaClaw-Client: pwa`, which picks the PWA's session; the session is the HttpOnly cookie, so
// no token passes through here. A signed-in request's 401 ends the session in sessionStore. A
// redirect is not followed: it is an API error, so no body with a password or a token goes to
// another address.
export class ApiClient {
  readonly #sessionStore: SessionStore;
  readonly #fetch: TFetch;

  constructor(sessionStore: SessionStore, fetcher: TFetch = (path, init) => fetch(path, init)) {
    this.#sessionStore = sessionStore;
    this.#fetch = fetcher;
  }

  // GETs path without a session: who is signed in, when the app starts
  get<T>(path: string, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#exchange("GET", path, undefined, schema);
  }

  // POSTs body to path without a session: sign-in and link checks
  post<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#exchange("POST", path, body, schema);
  }

  // GETs path in the session; a missing session answers as a 401 would, here and below
  getSignedIn<T>(path: string, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("GET", path, undefined, schema);
  }

  postSignedIn<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("POST", path, body, schema);
  }

  // PUTs body to path in the session. fetch has no timeout of its own, so a model change the
  // assistant verifies for minutes waits for the gateway's answer, which comes within its 250 s
  putSignedIn<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("PUT", path, body, schema);
  }

  async #signedIn<T>(
    method: string,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<TApiResult<T>> {
    const session: TOption<TSession> = this.#sessionStore.session.value;

    if (session === undefined) {
      return { kind: "apiError", status: UNAUTHORIZED, message: undefined };
    }

    const result = await this.#exchange(method, path, body, schema);

    if (result.kind === "apiError" && result.status === UNAUTHORIZED) {
      this.#sessionStore.end(session);
    }

    return result;
  }

  async #exchange<T>(
    method: string,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<TApiResult<T>> {
    const headers = new Headers({ [CLIENT_HEADER]: "pwa" });
    let payload: TOption<string>;

    if (body !== undefined) {
      headers.set("Content-Type", "application/json");
      payload = JSON.stringify(body);
    }

    let status: number;
    let ok: boolean;
    let text: string;

    try {
      const response = await this.#fetch(path, {
        method,
        headers,
        body: payload,
        credentials: "same-origin",
        redirect: "manual",
      });
      status = response.status;
      ok = response.ok;
      text = await response.text();
    } catch {
      return { kind: "networkFailure" };
    }

    let json: unknown;

    try {
      json = JSON.parse(text);
    } catch {
      // not JSON fails the schema
    }

    if (!ok) {
      const error = SErrorBody.safeParse(json);
      let message: TOption<string>;

      if (error.success) {
        message = error.data.error;
      }

      return { kind: "apiError", status, message };
    }

    const parsed = schema.safeParse(json);

    if (!parsed.success) {
      return { kind: "apiError", status, message: undefined };
    }

    return { kind: "success", value: parsed.data };
  }
}
