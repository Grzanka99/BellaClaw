import { afterEach, describe, expect, jest, test } from "bun:test";
import type { TOption } from "@bellaclaw/shared";
import { SessionStore } from "../local/SessionStore";
import { SOkBody } from "./ApiBodies";
import { ApiClient } from "./ApiClient";

const PHOTO = new Uint8Array([1, 2, 3]);

// lets the stream's pending promises run
async function settle() {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

describe("ApiClient stream", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("a stream silent for 70 s is lost, before its headers too, a keep-alive holds it, and the caller's abort ends it", async () => {
    jest.useFakeTimers();
    const encoder = new TextEncoder();
    let wire: TOption<ReadableStreamDefaultController<Uint8Array>>;
    const sessions = new SessionStore();
    sessions.save({ username: "ada" });
    let isAnswering = false;
    const api = new ApiClient(sessions, async (_path, init) => {
      if (!isAnswering) {
        // a request whose answer never comes
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }

      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            wire = controller;
          },
        }),
      );
    });
    let ended: unknown;
    const read = (signal: AbortSignal) => {
      ended = undefined;
      void api
        .streamSignedIn("/api/stream", signal, () => {})
        .then((result) => {
          ended = result;
        });
    };

    read(new AbortController().signal);
    await settle();
    jest.advanceTimersByTime(69_000);
    await settle();
    expect(ended).toBeUndefined();
    jest.advanceTimersByTime(1_000);
    await settle();
    expect(ended).toEqual({ kind: "networkFailure" });

    isAnswering = true;
    read(new AbortController().signal);
    await settle();
    jest.advanceTimersByTime(60_000);
    wire?.enqueue(encoder.encode(": keep-alive\n\n"));
    await settle();
    jest.advanceTimersByTime(69_000);
    await settle();
    expect(ended).toBeUndefined();

    jest.advanceTimersByTime(1_000);
    await settle();
    expect(ended).toEqual({ kind: "networkFailure" });

    const caller = new AbortController();
    read(caller.signal);
    await settle();
    caller.abort();
    await settle();

    expect(ended).toEqual({ kind: "networkFailure" });
  });
});

describe("ApiClient requests", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("a request with no answer fails after 70 s, and the model change and the image transfers after 270 s", async () => {
    jest.useFakeTimers();
    const sessions = new SessionStore();
    sessions.save({ username: "ada" });
    // no request is ever answered, as on a network that changed under it; each fails once its
    // signal aborts, as fetch does
    const api = new ApiClient(
      sessions,
      (_path, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const ended: Record<string, unknown> = {};
    const track = (name: string, request: Promise<unknown>) => {
      void request.then((result) => {
        ended[name] = result;
      });
    };
    const lost = { kind: "networkFailure" };

    track("list", api.getSignedIn("/api/conversations", SOkBody));
    track("model", api.putSignedInLongWait("/api/model", {}, SOkBody));
    track(
      "upload",
      api.postBytesSignedIn("/api/conversations/c1/media", new Blob([PHOTO]), SOkBody),
    );
    track("image", api.getBytesSignedIn("/api/conversations/c1/media/m1"));
    await settle();
    jest.advanceTimersByTime(69_999);
    await settle();
    expect(ended).toEqual({});

    jest.advanceTimersByTime(1);
    await settle();
    expect(ended).toEqual({ list: lost });

    jest.advanceTimersByTime(199_999);
    await settle();
    expect(ended).toEqual({ list: lost });

    jest.advanceTimersByTime(1);
    await settle();
    expect(ended).toEqual({ list: lost, model: lost, upload: lost, image: lost });
  });
});
