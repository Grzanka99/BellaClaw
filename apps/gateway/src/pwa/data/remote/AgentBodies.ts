// Request and answer bodies of the gateway's agent routes. The app calls an agent a bot.
import { z } from "zod";
import { EBotIcon } from "../../model/Chat";
import { EEffort } from "../../model/Models";
import type { TModelBody } from "./ChatBodies";

// an agent's settings as the conversation list has them; icon by its stored name
export const SAgentBody = z.object({
  icon: z.enum(EBotIcon),
  instructions: z.string(),
  description: z.string(),
  model: z.object({ provider: z.string(), model: z.string(), effort: z.enum(EEffort) }),
});

// POST /api/agents, answered with SConversationCreatedBody, and PUT /api/agents/{key}: every
// setting of an agent
export type TAgentSettingsBody = {
  name: string;
  icon: string;
  instructions: string;
  description: string;
  model: TModelBody;
};

// the answer of PUT /api/agents/{key} and of DELETE /api/conversations/{key}
export const SConversationKeyBody = z.object({ conversationKey: z.string() });

export type TAgentBody = z.infer<typeof SAgentBody>;
