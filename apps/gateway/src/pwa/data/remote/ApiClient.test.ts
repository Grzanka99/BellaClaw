import { afterEach, describe, expect, jest, test } from "bun:test";
import type { TOption } from "@bellaclaw/shared";
import { SessionStore } from "../local/SessionStore";
import { ApiClient } from "./ApiClient";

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
