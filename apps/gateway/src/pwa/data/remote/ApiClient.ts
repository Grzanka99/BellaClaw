import type { TOption } from "@bellaclaw/shared";
import type { z } from "zod";
import type { TSession } from "../../model/Account";
import type { SessionStore } from "../local/SessionStore";
import { SErrorBody } from "./ApiBodies";
import type { TApiResult } from "./ApiResult";

export const CLIENT_HEADER = "X-BellaClaw-Client";
const UNAUTHORIZED = 401;
// a stream silent this long is lost, as with the Android app's read timeout: the gateway sends a
// ping every 25 s
const STREAM_READ_TIMEOUT_MS = 70_000;
// a request unanswered this long is lost, as with the Android app's 70 s read timeout; the JSON
// bodies are small, so the whole request stands in for the silence Android times
const REQUEST_TIMEOUT_MS = 70_000;
// Past the gateway's 250 s wait for the assistant and its 255 s idle timeout, so their answer
// arrives first, as with the Android app's long wait. Image transfers have it too: an image is
// 5 MiB at most (MAX_IMAGE_BYTES), so even at 20 KiB/s a slow transfer that works ends in time
const LONG_WAIT_TIMEOUT_MS = 270_000;

export type TFetch = (path: string, init: RequestInit) => Promise<Response>;

// The one client of the gateway's app API, on the page's own origin. Every request carries
// `X-BellaClaw-Client: pwa`, which picks the PWA's session; the session is the HttpOnly cookie, so
// no token passes through here. A signed-in request's 401 ends the session in sessionStore. A
// redirect is not followed: it is an API error, so no body with a password or a token goes to
// another address.
export class ApiClient {
  readonly #sessionStore: SessionStore;
  readonly #fetch: TFetch;
  readonly #requestTimeoutMs: number;

  // requestTimeoutMs: how long an ordinary request may take; tests shorten it
  constructor(
    sessionStore: SessionStore,
    fetcher: TFetch = (path, init) => fetch(path, init),
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
  ) {
    this.#sessionStore = sessionStore;
    this.#fetch = fetcher;
    this.#requestTimeoutMs = requestTimeoutMs;
  }

  // GETs path without a session: who is signed in, when the app starts
  get<T>(path: string, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#exchange("GET", path, undefined, schema, this.#requestTimeoutMs);
  }

  // POSTs body to path without a session: sign-in and link checks
  post<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#exchange("POST", path, body, schema, this.#requestTimeoutMs);
  }

  // GETs path in the session; a missing session answers as a 401 would, here and below
  getSignedIn<T>(path: string, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("GET", path, undefined, schema, this.#requestTimeoutMs);
  }

  postSignedIn<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("POST", path, body, schema, this.#requestTimeoutMs);
  }

  // POSTs bytes to path in the session, their type as the Content-Type: an image upload
  postBytesSignedIn<T>(path: string, bytes: Blob, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("POST", path, bytes, schema, LONG_WAIT_TIMEOUT_MS);
  }

  // GETs the bytes at path in the session: an image, shown from a blob: URL
  async getBytesSignedIn(path: string): Promise<TApiResult<Blob>> {
    const session: TOption<TSession> = this.#sessionStore.session.value;

    if (session === undefined) {
      return { kind: "apiError", status: UNAUTHORIZED, message: undefined };
    }

    let response: Response;
    let blob: Blob;

    try {
      response = await this.#fetch(path, {
        method: "GET",
        headers: new Headers({ [CLIENT_HEADER]: "pwa" }),
        credentials: "same-origin",
        redirect: "manual",
        signal: AbortSignal.timeout(LONG_WAIT_TIMEOUT_MS),
      });
      blob = await response.blob();
    } catch {
      return { kind: "networkFailure" };
    }

    if (response.status === UNAUTHORIZED) {
      this.#sessionStore.end(session);
    }

    if (!response.ok) {
      return { kind: "apiError", status: response.status, message: undefined };
    }

    return { kind: "success", value: blob };
  }

  // Reads the server-sent event stream at path in the session, handing each event's type and data
  // to onEvent until the stream ends: success when the server closed it, networkFailure when the
  // connection broke, stayed silent past the read timeout, or signal aborted it. Read with fetch, so
  // it carries the client header, which EventSource cannot send. A 401 ends the session as
  // getSignedIn does
  async streamSignedIn(
    path: string,
    signal: AbortSignal,
    onEvent: (type: string, data: string) => void,
  ): Promise<TApiResult<undefined>> {
    const session: TOption<TSession> = this.#sessionStore.session.value;

    if (session === undefined) {
      return { kind: "apiError", status: UNAUTHORIZED, message: undefined };
    }

    // a connection gone with no reset on the wire never answers: the stream also ends when it stays
    // silent past the read timeout, its answer's headers included
    const stream = new AbortController();
    const end = () => {
      stream.abort();
    };
    signal.addEventListener("abort", end);
    let silence = setTimeout(end, STREAM_READ_TIMEOUT_MS);
    const stopWatching = () => {
      clearTimeout(silence);
      signal.removeEventListener("abort", end);
    };
    let response: Response;

    try {
      response = await this.#fetch(path, {
        method: "GET",
        headers: new Headers({ [CLIENT_HEADER]: "pwa" }),
        credentials: "same-origin",
        redirect: "manual",
        signal: stream.signal,
      });
    } catch {
      stopWatching();
      return { kind: "networkFailure" };
    }

    if (!response.ok || response.body === null) {
      stopWatching();

      if (response.status === UNAUTHORIZED) {
        this.#sessionStore.end(session);
      }

      await response.body?.cancel();

      return { kind: "apiError", status: response.status, message: undefined };
    }

    const reader = response.body.getReader();
    const cancel = () => {
      void reader.cancel();
    };
    stream.signal.addEventListener("abort", cancel);
    const decoder = new TextDecoder();
    let buffered = "";
    let type = "";

    try {
      while (!stream.signal.aborted) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        clearTimeout(silence);
        silence = setTimeout(end, STREAM_READ_TIMEOUT_MS);
        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";

        // the blank line that ends each event is skipped
        for (const line of lines) {
          if (line.startsWith("event:")) {
            type = line.slice("event:".length).trim();
          } else if (line.startsWith("data:")) {
            onEvent(type, line.slice("data:".length).trim());
          }
        }
      }
    } catch {
      return { kind: "networkFailure" };
    } finally {
      stream.signal.removeEventListener("abort", cancel);
      stopWatching();
    }

    if (stream.signal.aborted) {
      return { kind: "networkFailure" };
    }

    return { kind: "success", value: undefined };
  }

  // PUTs body to path in the session
  putSignedIn<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("PUT", path, body, schema, this.#requestTimeoutMs);
  }

  // PUTs body to path like putSignedIn, waiting up to the long wait for the answer: a model change
  // the assistant verifies for minutes
  putSignedInLongWait<T>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<TApiResult<T>> {
    return this.#signedIn("PUT", path, body, schema, LONG_WAIT_TIMEOUT_MS);
  }

  // DELETEs path in the session
  deleteSignedIn<T>(path: string, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("DELETE", path, undefined, schema, this.#requestTimeoutMs);
  }

  // DELETEs path like deleteSignedIn, waiting up to the long wait for the answer: a fact the
  // assistant forgets while its memory is busy
  deleteSignedInLongWait<T>(path: string, schema: z.ZodType<T>): Promise<TApiResult<T>> {
    return this.#signedIn("DELETE", path, undefined, schema, LONG_WAIT_TIMEOUT_MS);
  }

  async #signedIn<T>(
    method: string,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    timeoutMs: number,
  ): Promise<TApiResult<T>> {
    const session: TOption<TSession> = this.#sessionStore.session.value;

    if (session === undefined) {
      return { kind: "apiError", status: UNAUTHORIZED, message: undefined };
    }

    const result = await this.#exchange(method, path, body, schema, timeoutMs);

    if (result.kind === "apiError" && result.status === UNAUTHORIZED) {
      this.#sessionStore.end(session);
    }

    return result;
  }

  // a request unanswered after timeoutMs, its body included, is a network failure
  async #exchange<T>(
    method: string,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    timeoutMs: number,
  ): Promise<TApiResult<T>> {
    const headers = new Headers({ [CLIENT_HEADER]: "pwa" });
    let payload: TOption<BodyInit>;

    if (body instanceof Blob) {
      headers.set("Content-Type", body.type);
      payload = body;
    } else if (body !== undefined) {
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
        signal: AbortSignal.timeout(timeoutMs),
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
