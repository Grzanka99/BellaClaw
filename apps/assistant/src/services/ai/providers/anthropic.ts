import type { TOption } from "@bellaclaw/shared";
import { createProvider, type Provider } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { ANTHROPIC_MODELS } from "@earendil-works/pi-ai/providers/anthropic.models";

// NOTE: API key only. Pi's own Anthropic provider also takes a Claude subscription login and other
// ANTHROPIC_* credentials, which Anthropic forbids third-party apps to use. Requests carry the key
// from ANTHROPIC_API_KEY, so nothing else is resolved
export function anthropicProvider(): Provider<"anthropic-messages"> {
  return createProvider({
    id: "anthropic",
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com",
    auth: {
      apiKey: {
        name: "Anthropic API key",
        resolve: async ({ credential }) => {
          if (credential?.key === undefined) {
            return undefined;
          }

          return { auth: { apiKey: credential.key }, source: "ANTHROPIC_API_KEY" };
        },
      },
    },
    models: Object.values(ANTHROPIC_MODELS),
    api: anthropicMessagesApi(),
  });
}

export function getAnthropicApiKey(): string {
  const apiKey = Bun.env.ANTHROPIC_API_KEY;

  if (apiKey === undefined || apiKey.trim().length === 0) {
    throw new Error("Missing required environment variable ANTHROPIC_API_KEY");
  }

  // Pi sends a key like this as a Claude subscription token, under Claude Code's name
  if (apiKey.includes("sk-ant-oat")) {
    throw new Error(
      "ANTHROPIC_API_KEY holds a Claude subscription token; use an API key from the Claude Console",
    );
  }

  return apiKey;
}

// the reply for a request Anthropic refused because of the key or the credit, which only the
// server's owner can fix
export function describeAnthropicError(errorMessage: string): TOption<string> {
  if (errorMessage.includes("authentication_error")) {
    return "Anthropic rejected the API key. Set a valid ANTHROPIC_API_KEY on the server and restart BellaClaw.";
  }

  if (errorMessage.includes("billing_error") || /credit balance/i.test(errorMessage)) {
    return "The Anthropic API credit has run out. It comes back with the next monthly credit, or buy credits in the Claude Console.";
  }

  return undefined;
}
