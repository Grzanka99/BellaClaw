import { createLogger } from "@bellaclaw/shared";
import { Hono } from "hono";
import { registerAccountRoutes } from "./account-routes";
import type { TApiError } from "./api-types";
import { registerConversationRoutes } from "./conversation-routes";
import { registerLinkRoutes } from "./link-routes";
import {
  MAX_JSON_BODY_BYTES,
  sessionKind,
  type TEnv,
  type TGatewayDependencies,
} from "./route-support";
import { registerStreamRoute } from "./stream-route";

const MEDIA_UPLOAD_PATH = /^\/api\/conversations\/[^/]+\/media$/;
const API_PATH = /^\/api(\/|$)/;
// the old dashboard's page, its assets and the page of its !dashboard links
const DASHBOARD_PATH = /^\/(dashboard(\/|$)|link$)/;
// an API answer opened as a page runs nothing and cannot be framed
const API_CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'; sandbox";
// The PWA runs only its own files: no inline script or style, no eval, and script URLs only from its
// one Trusted Types policy, which makes the service worker's
const PWA_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types bellaclaw-sw",
].join("; ");
// powerful features no page of the gateway uses
const PERMISSIONS_POLICY = [
  "accelerometer",
  "ambient-light-sensor",
  "autoplay",
  "bluetooth",
  "camera",
  "display-capture",
  "encrypted-media",
  "gamepad",
  "geolocation",
  "gyroscope",
  "hid",
  "idle-detection",
  "local-fonts",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "picture-in-picture",
  "publickey-credentials-get",
  "screen-wake-lock",
  "serial",
  "usb",
  "xr-spatial-tracking",
]
  .map((feature) => `${feature}=()`)
  .join(", ");

const logger = createLogger("GATEWAY");

export function createApp(dependencies: TGatewayDependencies) {
  const { config, serveDashboard, servePwa } = dependencies;
  const app = new Hono<TEnv>();

  app.use(async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    // the link token sits in the URL of the page
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    c.header("Permissions-Policy", PERMISSIONS_POLICY);

    if (config.publicOrigin.startsWith("https:")) {
      c.header("Strict-Transport-Security", "max-age=63072000");
    }

    if (API_PATH.test(c.req.path)) {
      c.header("Cache-Control", "no-store");
      c.header("Content-Security-Policy", API_CONTENT_SECURITY_POLICY);
    } else if (!DASHBOARD_PATH.test(c.req.path)) {
      c.header("Content-Security-Policy", PWA_CONTENT_SECURITY_POLICY);
    }
  });

  // NOTE: every /api request of the PWA, reads included, whose Sec-Fetch-Site is present and not
  // same-origin is refused
  app.use(async (c, next) => {
    const reads = c.req.method === "GET" || c.req.method === "HEAD";
    const kind = sessionKind(c);
    const fetchSite = c.req.header("Sec-Fetch-Site");

    if (!reads && kind !== "bearer" && c.req.header("Origin") !== config.publicOrigin) {
      return c.json<TApiError>({ error: "Forbidden" }, 403);
    }

    if (
      kind === "pwa" &&
      API_PATH.test(c.req.path) &&
      fetchSite !== undefined &&
      fetchSite !== "same-origin"
    ) {
      return c.json<TApiError>({ error: "Forbidden" }, 403);
    }

    await next();
  });

  // NOTE: the server takes a body as large as an image, for the upload
  app.use(async (c, next) => {
    const upload = c.req.method === "POST" && MEDIA_UPLOAD_PATH.test(c.req.path);

    if (!upload && Number(c.req.header("Content-Length")) > MAX_JSON_BODY_BYTES) {
      return c.json<TApiError>({ error: "Request body too large" }, 413);
    }

    await next();
  });

  app.onError((error, c) => {
    logger.error(`${c.req.method} request failed: ${error}`);

    return c.json<TApiError>({ error: "Internal error" }, 500);
  });

  registerLinkRoutes(app, dependencies);
  registerAccountRoutes(app, dependencies);
  registerConversationRoutes(app, dependencies);
  registerStreamRoute(app, dependencies);

  app.all("/api/*", (c) => c.json<TApiError>({ error: "Not found" }, 404));

  app.get("/dashboard", (c) => serveDashboard(c.req.raw));
  app.get("/dashboard/*", (c) => serveDashboard(c.req.raw));
  app.get("/link", (c) => serveDashboard(c.req.raw));

  // every other path is the PWA, a single-page app: /app?token=… among them
  app.get("*", (c) => servePwa(c.req.raw));

  return app;
}
