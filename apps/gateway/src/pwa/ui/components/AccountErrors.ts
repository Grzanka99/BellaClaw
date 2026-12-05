import { EServerUrlProblem, type TAccountError, type TLoginLinkProblem } from "../../model/Account";
import type { TPushError } from "../../model/Push";
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";

// the server's own text when it sent one
export function accountErrorText(error: TAccountError): string {
  if (error.kind === "network") {
    return strings.error_network;
  }

  return error.message ?? strings.error_server_status(error.status);
}

export function pushErrorText(error: TPushError): string {
  if (error.kind === "browser") {
    return webStrings.notifications_failed(error.message);
  }

  return accountErrorText(error);
}

export function loginLinkProblemText(problem: TLoginLinkProblem): string {
  if (problem.kind === "notALoginLink") {
    return strings.error_link_not_login;
  }

  if (problem.kind === "incomplete") {
    return strings.error_link_incomplete;
  }

  if (problem.kind === "otherServer") {
    return webStrings.error_link_other_server;
  }

  if (problem.problem === EServerUrlProblem.Cleartext) {
    return strings.error_link_cleartext;
  }

  return strings.error_link_server_invalid;
}
