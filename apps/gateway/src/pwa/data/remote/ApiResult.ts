import type { TOption } from "@bellaclaw/shared";

// The outcome of one API request. apiError: the server answered outside 2xx, or with a 2xx body
// the client cannot read; message is the answer's `error` text, undefined when it had none.
// networkFailure: no answer, the server could not be reached
export type TApiResult<T> =
  | { kind: "success"; value: T }
  | { kind: "apiError"; status: number; message: TOption<string> }
  | { kind: "networkFailure" };
