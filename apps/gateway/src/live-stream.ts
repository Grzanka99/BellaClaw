import { createLogger, SGatewayStreamEvent, type TOption } from "@bellaclaw/shared";
import type { TAppStreamEvent } from "./api-types";
import type { TInternalApi } from "./internal-api";

type TAppStreamListener = (event: TAppStreamEvent) => void;

export type TLiveStream = {
  // listener: called with every event of the account while its stream is open. Returns what
  // closes it
  subscribe(accountId: string, listener: TAppStreamListener): () => void;
  // the stream of listener answered a check or ping: it counts toward presence for ackMs
  ack(accountId: string, listener: TAppStreamListener): void;
  // sends listener the account's running turns: for each conversation typing, if on, then its steps
  replay(accountId: string, listener: TAppStreamListener): void;
};

// an open stream: while it counts toward presence, the timer that ends that
type TStream = { stale: TOption<ReturnType<typeof setTimeout>> };

// a conversation's turn as last seen: whether it is typing, and its steps by stepId in arrival order
type TTurn = { typing: boolean; steps: Map<string, TAppStreamEvent> };

const logger = createLogger("LIVE-STREAM");

// NOTE: one stream from the assistant for every account, fanned out to the app streams of each
// account, replies included. Typing and steps of running turns are kept, so a newly opened app
// stream is sent them right after its check; replies are not. Whenever that stream opens or drops,
// the kept turns are forgotten and every app stream is told to check revisions, because events of
// the time between are lost and typing may have stopped unseen.
// The assistant learns which accounts have an app stream that counts toward presence here: the
// whole set, sent on each connection and whenever an account's first such stream starts counting or
// its last one stops, one report at a time; a failed report is sent again after retryMs. An app
// stream counts only while its last ack is younger than ackMs: a phone that lost its network sends
// no close, and an app that never acks counts as absent. retryMs: the wait before connecting or
// reporting again; silenceMs: how long the stream may send nothing, not even a keep-alive, before
// it counts as lost
export function createLiveStream(
  internalApi: TInternalApi,
  retryMs: number,
  silenceMs: number,
  ackMs: number,
) {
  // by account public id: each listener with its stream
  const listeners = new Map<string, Map<TAppStreamListener, TStream>>();
  // the number of app streams that count toward presence, by account public id
  const appStreams = new Map<string, number>();
  const presence = { connected: false, reporting: false, changed: false };
  // by account public id, then conversationKey; a turn's steps are kept until its typing ends
  const turns = new Map<string, Map<string, TTurn>>();

  // NOTE: the assistant forgets the set when the connection drops, so nothing is sent without one
  async function reportPresence(): Promise<void> {
    if (!presence.connected) {
      return;
    }

    if (presence.reporting) {
      presence.changed = true;
      return;
    }

    presence.reporting = true;

    do {
      presence.changed = false;
      const reported = await internalApi.reportPresence([...appStreams.keys()]);

      if ("error" in reported) {
        presence.changed = true;
        await Bun.sleep(retryMs);
      }
    } while (presence.changed && presence.connected);

    presence.reporting = false;
  }

  function countPresence(accountId: string, change: number): void {
    const count = (appStreams.get(accountId) ?? 0) + change;

    if (count === 0) {
      appStreams.delete(accountId);
    } else {
      appStreams.set(accountId, count);
    }

    if (count === 0 || (change > 0 && count === 1)) {
      void reportPresence();
    }
  }

  function checkAll(): void {
    turns.clear();

    for (const accountListeners of listeners.values()) {
      for (const listener of accountListeners.keys()) {
        listener({ type: "check" });
      }
    }
  }

  function dispatch(line: string): void {
    let decoded: unknown;

    try {
      decoded = JSON.parse(line);
    } catch {
      logger.error("The assistant's stream sent a line that is not JSON");
      return;
    }

    const parsed = SGatewayStreamEvent.safeParse(decoded);

    if (!parsed.success) {
      logger.error("The assistant's stream sent an unknown event");
      return;
    }

    // the server's update concerns every account; the server answers only an account that may see it
    if (parsed.data.type === "server") {
      for (const accountListeners of listeners.values()) {
        for (const listener of accountListeners.keys()) {
          listener({ type: "server" });
        }
      }

      return;
    }

    const { accountId, ...event } = parsed.data;

    if (event.type === "typing" || event.type === "deleted" || event.type === "step") {
      const accountTurns = turns.get(accountId) ?? new Map<string, TTurn>();
      const turn = accountTurns.get(event.conversationKey) ?? { typing: false, steps: new Map() };

      if (event.type === "typing" && event.typing) {
        turn.typing = true;
        accountTurns.set(event.conversationKey, turn);
      } else if (event.type === "step") {
        turn.steps.set(event.stepId, event);
        accountTurns.set(event.conversationKey, turn);
      } else {
        accountTurns.delete(event.conversationKey);
      }

      if (accountTurns.size === 0) {
        turns.delete(accountId);
      } else {
        turns.set(accountId, accountTurns);
      }
    }

    for (const listener of listeners.get(accountId)?.keys() ?? []) {
      listener(event);
    }
  }

  // resolves when the stream ends, fails or stays silent too long; a silent stream is cancelled
  async function read(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffered = "";
    let silence: TOption<ReturnType<typeof setTimeout>>;

    try {
      while (true) {
        silence = setTimeout(() => {
          logger.warning("The assistant's stream went silent");
          void reader.cancel();
        }, silenceMs);
        const { done, value } = await reader.read();
        clearTimeout(silence);

        if (done) {
          return;
        }

        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";

        // an empty line is a keep-alive
        for (const line of lines) {
          if (line.length > 0) {
            dispatch(line);
          }
        }
      }
    } catch (error) {
      logger.error(`The assistant's stream failed: ${error}`);
    } finally {
      clearTimeout(silence);
    }
  }

  return {
    subscribe(accountId: string, listener: TAppStreamListener): () => void {
      let accountListeners = listeners.get(accountId);

      if (accountListeners === undefined) {
        accountListeners = new Map();
        listeners.set(accountId, accountListeners);
      }

      const entry: TStream = { stale: undefined };
      accountListeners.set(listener, entry);
      let open = true;

      // NOTE: a stream may release its subscription more than once
      return () => {
        if (!open) {
          return;
        }

        open = false;
        accountListeners.delete(listener);

        if (accountListeners.size === 0 && listeners.get(accountId) === accountListeners) {
          listeners.delete(accountId);
        }

        if (entry.stale !== undefined) {
          clearTimeout(entry.stale);
          countPresence(accountId, -1);
        }
      };
    },

    ack(accountId: string, listener: TAppStreamListener): void {
      const entry = listeners.get(accountId)?.get(listener);

      if (entry === undefined) {
        return;
      }

      if (entry.stale === undefined) {
        countPresence(accountId, 1);
      } else {
        clearTimeout(entry.stale);
      }

      entry.stale = setTimeout(() => {
        entry.stale = undefined;
        countPresence(accountId, -1);
      }, ackMs);
    },

    replay(accountId: string, listener: TAppStreamListener): void {
      for (const [conversationKey, turn] of turns.get(accountId) ?? []) {
        if (turn.typing) {
          listener({ type: "typing", conversationKey, typing: true });
        }

        for (const step of turn.steps.values()) {
          listener(step);
        }
      }
    },

    // keeps the stream from the assistant open until signal aborts
    async follow(signal: AbortSignal): Promise<void> {
      while (!signal.aborted) {
        const opened = await internalApi.openStream(signal);

        if ("data" in opened) {
          presence.connected = true;
          void reportPresence();
          checkAll();
          await read(opened.data);
          presence.connected = false;
          checkAll();

          if (!signal.aborted) {
            logger.warning("The assistant's stream closed; connecting again");
          }
        }

        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", done);
            resolve();
          };
          const timer = setTimeout(done, retryMs);
          signal.addEventListener("abort", done);
        });
      }
    },
  };
}
