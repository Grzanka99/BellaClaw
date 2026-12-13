import type { TOption } from "@bellaclaw/shared";

// Where a run of the server's update is; the server names each in lower case
export enum EServerUpdateState {
  Running = "running",
  Done = "done",
  Failed = "failed",
}

// The latest run the Update button started: its latest step's text
export type TServerUpdate = { text: string; state: EServerUpdateState };

// The server: whether the account canUpdate it, the running commit, short, and the latest update,
// undefined before the first
export type TServer = {
  canUpdate: boolean;
  commit: TOption<string>;
  update: TOption<TServerUpdate>;
};
