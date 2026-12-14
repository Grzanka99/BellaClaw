import type { TOption } from "@bellaclaw/shared";

export enum EAuthor {
  User = "user",
  Assistant = "assistant",
}

// Where a message is: with the server (in its history, or a send it accepted), or sent from this
// page and not accepted
export enum ESendState {
  Stored = "stored",
  Pending = "pending",
  Failed = "failed",
}

// An image of a user's message; mediaId is undefined for one the server does not keep. A send from
// this page shows its picked file, local, until history's row replaces it
export type TMessageImage = { mediaId: TOption<string>; mimeType: string; local: TOption<Blob> };

// An image picked on this page that the server takes: its file and type
export type TPickedImage = { file: Blob; mimeType: string };

// the most images one message takes from this page
export const MAX_PICKED_IMAGES = 10;

// Why a picked image is refused on the page, before any upload; TooMany: it came past
// MAX_PICKED_IMAGES
export enum EImageRefusal {
  TooLarge = "tooLarge",
  UnsupportedType = "unsupportedType",
  TooMany = "tooMany",
}

// A picked image checked against the server's limits
export type TImageCheck =
  | { kind: "ready"; image: TPickedImage }
  | { kind: "refused"; reason: EImageRefusal };

// One thing the assistant did for a reply (a tool call), as the server labels it; tool is the
// tool's name. startedAt: epoch ms; durationMs is undefined while it runs
export type TActivityStep = {
  tool: string;
  label: string;
  detail: string;
  startedAt: number;
  durationMs: TOption<number>;
  failed: boolean;
};

// Where a command's run is; the server names each in lower case
export enum ECommandState {
  Running = "running",
  Done = "done",
  Failed = "failed",
}

// The colour of a command row's status label; the server names each in lower case
export enum ECommandTone {
  Neutral = "neutral",
  Good = "good",
  Warning = "warning",
  Bad = "bad",
}

// One item a command lists: its title, a status label coloured by its tone, and a detail line
export type TCommandRow = {
  title: string;
  status: TOption<{ label: string; tone: ECommandTone }>;
  detail: TOption<string>;
};

// One run of the catalog command name (without "!"), on each row of the run: its state and short
// outcome as of that row, and the rows it listed
export type TCommandRun = {
  runId: string;
  name: string;
  state: ECommandState;
  outcome: TOption<string>;
  rows: TCommandRow[];
};

// The card of a finished list in the chat: the list's name and how many items it had, all done
export type TFinishedList = { name: string; total: number };

// A row of a chat's history: a message or a display row (a command and its reply, a notice),
// drawn by its author. sentAt: epoch ms; text is empty for a message of images only. A failed send
// has the server's failure text when it gave one. An assistant
// reply has the steps that led to it, by start; a scheduled one is a delivery of a scheduled job. A
// finishedList row is the card of a list the first time it finished; a doneReminder row the done
// receipt of the nagging reminder of that title. A row of a command's run has its command; a send from the app, and a confidential reply to one, its clientMessageId
export type TMessage = {
  id: string;
  chatId: string;
  author: EAuthor;
  text: string;
  sentAt: number;
  images: TMessageImage[];
  sendState: ESendState;
  failure: TOption<string>;
  steps: TActivityStep[];
  scheduled: boolean;
  finishedList: TOption<TFinishedList>;
  doneReminder: TOption<string>;
  command: TOption<TCommandRun>;
  clientMessageId: TOption<string>;
};
