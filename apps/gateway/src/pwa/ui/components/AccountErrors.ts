import { EServerUrlProblem, type TAccountError, type TLoginLinkProblem } from "../../model/Account";
import { EPushStep, type TPushError } from "../../model/Push";
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";

// the server's own text when it sent one
export function accountErrorText(error: TAccountError): string {
  if (error.kind === "network") {
    return strings.error_network;
  }

  return error.message ?? strings.error_server_status(error.status);
}

const PUSH_STEPS: Record<EPushStep, string> = {
  [EPushStep.Permission]: webStrings.notifications_step_permission,
  [EPushStep.ServiceWorker]: webStrings.notifications_step_service_worker,
  [EPushStep.Subscribe]: webStrings.notifications_step_subscribe,
  [EPushStep.Register]: webStrings.notifications_step_register,
};

// names the step that failed, so the phone tells why
export function pushErrorText(error: TPushError): string {
  if (error.step === EPushStep.Register) {
    return webStrings.notifications_failed(PUSH_STEPS[error.step], accountErrorText(error.error));
  }

  return webStrings.notifications_failed(PUSH_STEPS[error.step], error.message);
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
