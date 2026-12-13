import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { SCommandRun, SCommandState } from "./commands";

// NOTE: the assistant and the updater container share no network API. They exchange files in one
// folder both mount, named by BELLACLAW_UPDATER_DIR, so a message waits there while either side
// restarts. A writer creates a file under another name and renames it into place.

// written by the assistant when a chat sends !update or the app's Update button is pressed; the
// updater deletes it as it takes it
export const UPDATER_REQUEST_FILE = "request.json";
// one .json file per status line, written by the updater; the assistant sends them in name order
// and deletes each
export const UPDATER_NOTICES_DIR = "notices";
// written by the assistant when its boot completes; the updater deletes it before it restarts the
// assistant and waits for it to come back
export const UPDATER_READY_FILE = "ready";

// who asked for an update and hears its status lines. chat: the owner key of the chat that sent
// !update (chatId) and that run (runId); app: the app's Update button, whose run (runId) is the
// server's latest update, shown in the app's Server row and in no chat
export const SUpdateRequest = z.discriminatedUnion("source", [
  z.object({ source: z.literal("chat"), chatId: z.string(), runId: z.string() }).strict(),
  z.object({ source: z.literal("app"), runId: z.string() }).strict(),
]);
// one status line of an update. chat: to the chat's owner key (chatId), as a step of its !update
// run (command); app: a step of the app's run (runId), with its state and outcome
export const SUpdateNotice = z.discriminatedUnion("source", [
  z
    .object({
      source: z.literal("chat"),
      chatId: z.string(),
      text: z.string(),
      command: SCommandRun,
    })
    .strict(),
  z
    .object({
      source: z.literal("app"),
      runId: z.string(),
      text: z.string(),
      state: SCommandState,
      outcome: z.string(),
    })
    .strict(),
]);

export type TUpdateRequest = z.infer<typeof SUpdateRequest>;
export type TUpdateNotice = z.infer<typeof SUpdateNotice>;

// directory: BELLACLAW_UPDATER_DIR; replaces a request the updater has not taken yet
export async function writeUpdateRequest(
  directory: string,
  request: TUpdateRequest,
): Promise<void> {
  const temporary = join(directory, `.${UPDATER_REQUEST_FILE}.${crypto.randomUUID()}`);

  await mkdir(directory, { recursive: true });
  await Bun.write(temporary, JSON.stringify(request));
  await rename(temporary, join(directory, UPDATER_REQUEST_FILE));
}
