import type { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { TAppStreamEvent } from "./api-types";
import {
  appSessionToken,
  bearerToken,
  createRequireSession,
  PWA_COOKIE,
  sessionKind,
  type TEnv,
  type TGatewayDependencies,
} from "./route-support";

// NOTE: well under the 255 s idle timeout, and the usual idle limits of a proxy
const STREAM_KEEP_ALIVE_MS = 25_000;
const MAX_ACCOUNT_STREAMS = 4;

export function registerStreamRoute(
  app: Hono<TEnv>,
  { store, internalApi, liveStream }: TGatewayDependencies,
) {
  const requireSession = createRequireSession(store, internalApi);
  // what ends and what acks each open stream, with the token of its app session, by account public
  // id, oldest first
  const streamEnds = new Map<string, { end: () => void; ack: () => void; appSession: string }[]>();

  // NOTE: the app's live stream: nudges, typing and steps of the signed-in account only, keys and
  // revisions, and the account's confidential replies. It opens with a check,
  // so the client compares revisions for whatever changed before it connected, then the typing and
  // steps of the account's running turns, which the check made the client drop. It belongs to the
  // session that opened it: before each event and ping the session is read, without sliding
  // it, and a session that ended closes the stream. Closing the connection releases the listener
  // and the timer. HEAD opens no stream. An account holds MAX_ACCOUNT_STREAMS at most: one more
  // ends its oldest, so a phone that reconnects past dead connections is served and no account
  // holds connections without bound. An app session holds one stream: a new one ends the older,
  // which a phone that changed network may have left dead and counting toward presence. The PWA's
  // session is an app session here too. A stream counts toward presence only while its app acks
  // its check and pings
  app.get("/api/stream", requireSession, (c) => {
    const headers = { "Content-Type": "text/event-stream", "Cache-Control": "no-store" };

    if (c.req.method === "HEAD") {
      return new Response(null, { headers });
    }

    let sessionLive: () => boolean;
    let appSession: string;
    const kind = sessionKind(c);

    if (kind === "bearer") {
      const bearer = bearerToken(c) ?? "";
      appSession = bearer;
      sessionLive = () => store.findAppSession(bearer) !== undefined;
    } else {
      const token = getCookie(c, PWA_COOKIE) ?? "";
      appSession = token;
      sessionLive = () => store.findPwaSession(token, Date.now()) !== undefined;
    }

    const accountId = c.var.account.publicId;
    let ends = streamEnds.get(accountId);

    if (ends === undefined) {
      ends = [];
      streamEnds.set(accountId, ends);
    }

    const accountEnds = ends;
    const encoder = new TextEncoder();
    let release = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const end = () => {
          release();
          controller.close();
        };
        const write = (chunk: string) => {
          if (!sessionLive()) {
            end();
            return;
          }

          controller.enqueue(encoder.encode(chunk));
        };
        const send = ({ type, ...data }: TAppStreamEvent) => {
          write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        const close = liveStream.subscribe(accountId, send);
        const ack = () => liveStream.ack(accountId, send);
        const keepAlive = setInterval(() => {
          send({ type: "ping" });
        }, STREAM_KEEP_ALIVE_MS);
        release = () => {
          clearInterval(keepAlive);
          close();
          const index = accountEnds.findIndex((entry) => entry.end === end);

          if (index !== -1) {
            accountEnds.splice(index, 1);
          }
        };

        accountEnds.find((entry) => entry.appSession === appSession)?.end();

        if (accountEnds.length >= MAX_ACCOUNT_STREAMS) {
          accountEnds[0]?.end();
        }

        accountEnds.push({ end, ack, appSession });
        c.req.raw.signal.addEventListener("abort", release, { once: true });
        send({ type: "check" });
        liveStream.replay(accountId, send);
      },
      cancel() {
        release();
      },
    });

    return new Response(body, { headers });
  });

  // NOTE: the app's answer to its stream's check or ping; it acks the stream of its session
  app.post("/api/stream/ack", requireSession, (c) => {
    const token = appSessionToken(c);

    streamEnds
      .get(c.var.account.publicId)
      ?.find((entry) => entry.appSession === token)
      ?.ack();

    return c.json({ ok: true });
  });
}
