import { COMMAND_CATALOG, createGatewayLinkToken } from "@bellaclaw/shared";
import { IdentityService } from "../identity";
import { EMessagePlatform } from "../messaging/types";
import type { TCommand } from "./types";

// A one-time link to the app's page, signed for the address the command came from. The page opens
// the app with the link and the server URL, or shows them as a code to copy.
// NOTE: a link signs in with a chat; the app's own address is none, and the app is signed in
export const appCommand: TCommand = {
  entry: COMMAND_CATALOG.app,
  handler: async (_chatId, _args, _ctx, address) => {
    if (address.channel === EMessagePlatform.App) {
      return {
        text: "This app is signed in to your account already; another device signs in with your username and password, or with a link asked from a linked Signal or Discord chat.",
        state: "done",
        outcome: "already signed in",
      };
    }

    const publicUrl = Bun.env.BELLACLAW_GATEWAY_PUBLIC_URL?.trim();
    const secret = Bun.env.BELLACLAW_GATEWAY_SECRET?.trim();

    if (!publicUrl || !secret) {
      return { text: "The gateway is not configured.", state: "failed", outcome: "not configured" };
    }

    const token = createGatewayLinkToken(
      secret,
      IdentityService.instance.addressKey(address),
      Date.now(),
    );

    return {
      confidential: `${publicUrl.replace(/\/$/, "")}/app?token=${token}\nThis link works once and expires in 10 minutes.`,
      state: "done",
      outcome: "link sent",
    };
  },
};
