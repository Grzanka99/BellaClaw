import type { TOption } from "@bellaclaw/shared";
import { EServerUrlProblem, type TLoginLink, type TLoginLinkProblem } from "../model/Account";

export type TServerUrlCheck =
  | { kind: "valid"; url: string }
  | { kind: "invalid"; problem: EServerUrlProblem };

export type TLoginLinkCheck =
  | { kind: "valid"; link: TLoginLink }
  | { kind: "invalid"; problem: TLoginLinkProblem };

// Trims input and checks it is an absolute https:// address (http:// only when allowCleartext),
// with no credentials, query or fragment, and a port, if any, in 1–65535. The result has a
// lowercase scheme and host, no default port and no trailing slash.
export function checkServerUrl(input: string, allowCleartext: boolean): TServerUrlCheck {
  const trimmed = input.trim();

  let url: URL;

  try {
    url = new URL(trimmed);
  } catch {
    return { kind: "invalid", problem: EServerUrlProblem.Invalid };
  }

  const scheme = url.protocol.slice(0, -1);
  // URL refuses a port past 65535 but keeps a port of 0
  const port = Number(url.port);

  if (
    (scheme !== "https" && scheme !== "http") ||
    url.hostname.length === 0 ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    trimmed.includes("?") ||
    trimmed.includes("#") ||
    (url.port.length > 0 && port === 0)
  ) {
    return { kind: "invalid", problem: EServerUrlProblem.Invalid };
  }

  if (scheme === "http" && !allowCleartext) {
    return { kind: "invalid", problem: EServerUrlProblem.Cleartext };
  }

  const path = url.pathname.replace(/\/+$/, "");

  return { kind: "valid", url: `${url.protocol}//${url.host}${path}` };
}

// Reads `bellaclaw://login?server=<url>&token=<token>`, as a pasted code; the server follows
// checkServerUrl.
export function parseLoginLink(text: string, allowCleartext: boolean): TLoginLinkCheck {
  let url: URL;

  try {
    url = new URL(text.trim());
  } catch {
    return { kind: "invalid", problem: { kind: "notALoginLink" } };
  }

  if (url.protocol.toLowerCase() !== "bellaclaw:" || url.host.toLowerCase() !== "login") {
    return { kind: "invalid", problem: { kind: "notALoginLink" } };
  }

  const parameters = new Map<string, string>();

  for (const pair of url.search.slice(1).split("&")) {
    const separator = pair.indexOf("=");

    if (separator === -1) {
      continue;
    }

    try {
      parameters.set(
        pair.slice(0, separator),
        decodeURIComponent(pair.slice(separator + 1).replaceAll("+", " ")),
      );
    } catch {
      // a malformed %-escape
      return { kind: "invalid", problem: { kind: "notALoginLink" } };
    }
  }

  const server: TOption<string> = parameters.get("server");
  const token: TOption<string> = parameters.get("token");

  if (server === undefined || server.trim() === "" || token === undefined || token.trim() === "") {
    return { kind: "invalid", problem: { kind: "incomplete" } };
  }

  const serverCheck = checkServerUrl(server, allowCleartext);

  if (serverCheck.kind === "invalid") {
    return { kind: "invalid", problem: { kind: "badServer", problem: serverCheck.problem } };
  }

  return { kind: "valid", link: { serverUrl: serverCheck.url, token } };
}
