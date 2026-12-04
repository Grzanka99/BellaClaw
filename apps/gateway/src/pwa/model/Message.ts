import type { TOption } from "@bellaclaw/shared";

export enum EAuthor {
  User = "user",
  Assistant = "assistant",
}

// An image of a user's message; mediaId is undefined for one the server does not keep
export type TMessageImage = { mediaId: TOption<string>; mimeType: string };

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
// drawn by its author. sentAt: epoch ms; text is empty for a message of images only. An assistant
// reply has the steps that led to it, by start; a scheduled one is a delivery of a scheduled job. A
// finishedList row is the card of a list the first time it finished. A row of a command's run has
// its command; a send from the app, and a confidential reply to one, its clientMessageId
export type TMessage = {
  id: string;
  chatId: string;
  author: EAuthor;
  text: string;
  sentAt: number;
  images: TMessageImage[];
  steps: TActivityStep[];
  scheduled: boolean;
  finishedList: TOption<TFinishedList>;
  command: TOption<TCommandRun>;
  clientMessageId: TOption<string>;
};
