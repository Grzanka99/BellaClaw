import { EEventType } from "@bellaclaw/database";
import { REPOSITORY_ROOT, type TGatewayServer } from "@bellaclaw/shared";
import { AuthorizationService } from "../authorization";
import { DatabaseConnector } from "../database";
import type { TAccountKeys } from "../identity";
import { EMessagePlatform } from "../messaging/types";
import { ServerUpdate } from "../server-update";
import { COMMAND_TIMEOUT_MS, requestOutcome } from "./outcomes";
import { errorResponse, systemTrace } from "./shared";

// the running commit: the image holds the checkout's .git, as the updater checks
async function readCommit(): Promise<string> {
  const git = Bun.spawn(["git", "rev-parse", "--short=7", "HEAD"], {
    cwd: REPOSITORY_ROOT,
    stdout: "pipe",
    stderr: "ignore",
  });
  return (await new Response(git.stdout).text()).trim();
}

// the server's update for an account that may start it, as an activated chat may send !update;
// accountId stands for the app's address
export async function handleServer(accountId: string): Promise<Response> {
  const activated = await AuthorizationService.instance.isActivated({
    channel: EMessagePlatform.App,
    address: accountId,
  });
  const body: TGatewayServer = { canUpdate: activated };

  if (activated) {
    body.commit = await readCommit();
    body.update = await DatabaseConnector.instance.run((db) => ServerUpdate.instance.latest(db));
  }

  return Response.json(body);
}

// starts the server's update on the global lane, or answers the run still running; 403 for an
// account that may not
export async function handleServerUpdate(
  accountId: string,
  account: TAccountKeys,
): Promise<Response> {
  const activated = await AuthorizationService.instance.isActivated({
    channel: EMessagePlatform.App,
    address: accountId,
  });

  if (!activated) {
    return errorResponse(
      "Updating requires BELLACLAW_ACTIVATION_TOKEN and an activated account.",
      403,
      undefined,
    );
  }

  const body: TGatewayServer = {
    canUpdate: true,
    commit: await readCommit(),
    update: await requestOutcome(
      systemTrace(account.conversationKey),
      "global",
      EEventType.ServerUpdateRequested,
      {},
      EEventType.ServerUpdateChanged,
      (update) => update,
      COMMAND_TIMEOUT_MS,
      "Starting the update timed out",
    ),
  };

  return Response.json(body);
}
