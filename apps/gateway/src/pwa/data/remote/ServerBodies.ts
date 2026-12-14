// Answer bodies of the gateway's server routes, checked as they arrive.
import { z } from "zod";
import { EServerUpdateState } from "../../model/Server";

// GET /api/server, and POST /api/server/update after the start. Without canUpdate the rest is
// absent; update: the latest run the Update button started, text its latest step
export const SServerBody = z.object({
  canUpdate: z.boolean(),
  commit: z.string().optional(),
  update: z.object({ text: z.string(), state: z.enum(EServerUpdateState) }).optional(),
});

export type TServerBody = z.infer<typeof SServerBody>;
