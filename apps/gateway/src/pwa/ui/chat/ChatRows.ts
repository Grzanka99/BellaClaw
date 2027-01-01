import type { TOption } from "@bellaclaw/shared";
import {
  EAuthor,
  ECommandState,
  ESendState,
  type TActivityStep,
  type TCommandRow,
  type TCommandRun,
  type TMessage,
} from "../../model/Message";
import type { TReminder } from "../../model/Reminder";
import { dayOf } from "../components/TimeFormat";

// One row of a reply's activity: a step, the pause before the next step when it lasted a second or
// more, or Thinking: no step runs and the reply is not there yet
export type TActivityRow =
  | { kind: "step"; step: TActivityStep }
  | { kind: "thought"; seconds: number }
  | { kind: "thinking" };

// A reply or notice of a command's run: its rows when it listed any, else its text
export type TCommandLine = { text: string; state: ECommandState; rows: TCommandRow[] };

// One row of the conversation: a day label, a message, a reply's activity, a command's run or a
// snoozed reminder.
//
// A day is keyed by its section's oldest message, since one date can head two sections; day is
// the local midnight (epoch ms).
//
// An activity card shows below a reply that took steps, which ran seconds from the first start to
// the last end, or live below the newest row while the reply is in progress (rows empty before its
// first step). The reply keeps its live card's key, so the card stays one list item.
//
// A command's run is one card in place of its request and reply rows: headed by the command as
// sent, with the state and outcome of its newest row and one line per reply or notice. It is keyed
// by the request's client message id when it has one, so a send's pending card stays the same
// item once history has the run. A send that failed has sendState Failed, its failure text when
// the server gave one, and retryId to send it again.
//
// A snoozed reminder shows at the end of the chat, drawn from its state until its next fire
export type TChatRow =
  | { kind: "day"; key: string; day: number }
  | { kind: "item"; key: string; message: TMessage; repeat: boolean }
  | {
      kind: "activity";
      key: string;
      rows: TActivityRow[];
      seconds: number;
      isLive: boolean;
      sentAt?: number;
    }
  | {
      kind: "command";
      key: string;
      header: string;
      state: ECommandState;
      outcome: TOption<string>;
      lines: TCommandLine[];
      isFolded: boolean;
      sendState: ESendState;
      failure: TOption<string>;
      retryId: TOption<string>;
    }
  | { kind: "snoozed"; key: string; reminder: TReminder };

// The key of the newest of the reader's sends still pending in rows (newest first): the row the
// list follows, whatever rows end the chat below it
export function pendingSendKey(rows: TChatRow[]): TOption<string> {
  return rows.find(
    (row) =>
      (row.kind === "item" && row.message.sendState === ESendState.Pending) ||
      (row.kind === "command" && row.sendState === ESendState.Pending),
  )?.key;
}

// message's id in its rows, the same for its pending and stored copies: the author and client
// message id of a send from the app or a confidential reply to one, else its id
function rowId(message: TMessage): string {
  if (message.clientMessageId === undefined) {
    return message.id;
  }

  return `${message.author}-${message.clientMessageId}`;
}

// messages (oldest first) as list rows, newest first, with a day row above each day's messages and
// an activity card below each reply that took steps, keyed by activityKeys for its first step's
// start when it has one there. The rows of a command's run are one command card where its first
// row is.
export function chatRows(
  messages: TMessage[],
  activityKeys: ReadonlyMap<number, string> = new Map(),
): TChatRow[] {
  // a run's card is keyed by its request's client message id when it has one, else by its run id
  const requestIds = new Map<string, string>();

  for (const message of messages) {
    if (message.command !== undefined && message.clientMessageId !== undefined) {
      requestIds.set(message.command.runId, message.clientMessageId);
    }
  }

  const cardKeyOf = (message: TMessage, command: TCommandRun) =>
    message.clientMessageId ?? requestIds.get(command.runId) ?? command.runId;
  const runs = new Map<string, [TMessage, TCommandRun][]>();

  for (const message of messages) {
    if (message.command !== undefined) {
      const cardKey = cardKeyOf(message, message.command);
      runs.set(cardKey, [...(runs.get(cardKey) ?? []), [message, message.command]]);
    }
  }

  const rows: TChatRow[] = [];
  const placed = new Set<string>();
  let day: TOption<number>;

  for (const message of messages) {
    const date = dayOf(message.sentAt).getTime();

    if (date !== day) {
      day = date;
      rows.push({ kind: "day", key: `day-${rowId(message)}`, day: date });
    }

    if (message.command !== undefined) {
      const cardKey = cardKeyOf(message, message.command);

      if (!placed.has(cardKey)) {
        placed.add(cardKey);
        rows.push(commandCard(cardKey, runs.get(cardKey) ?? []));
      }

      continue;
    }

    const previous = rows.at(-1);
    const repeat =
      message.scheduled &&
      previous?.kind === "item" &&
      previous.message.scheduled &&
      previous.message.text === message.text;
    rows.push({ kind: "item", key: `message-${rowId(message)}`, message, repeat });

    if (message.steps.length > 0) {
      const start = Math.min(...message.steps.map((step) => step.startedAt));
      const end = Math.max(...message.steps.map((step) => step.startedAt + (step.durationMs ?? 0)));
      const seconds = Math.max(Math.round((end - start) / 1000), 1);
      rows.push({
        kind: "activity",
        key: activityKeys.get(start) ?? `activity-${message.id}`,
        rows: activityRows(message.steps, false),
        seconds,
        isLive: false,
        sentAt: message.sentAt,
      });
    }
  }

  return rows.reverse();
}

// The card of one run's rows, oldest first. Its state and outcome are the newest stored or streamed
// row's, the pending send's only while it has none. A reply that only repeats its outcome adds no
// line. A failed send's card shows open, so its retry shows; any other finished one starts folded
function commandCard(cardKey: string, rows: [TMessage, TCommandRun][]): TChatRow {
  const request = rows.find(([message]) => message.author === EAuthor.User)?.[0];
  const newest = (rows.findLast(
    ([message, command]) => command.runId !== `pending-${message.clientMessageId}`,
  ) ?? rows[rows.length - 1])?.[1];
  const sendState = request?.sendState ?? ESendState.Stored;
  const failed = sendState === ESendState.Failed;
  const replies = rows.filter(
    ([message, command]) =>
      message.author === EAuthor.Assistant && message.text !== command.outcome,
  );
  // a step a later step followed has ended, though its row was stored running
  const lines = replies.map(([message, command], index) => {
    let state = command.state;

    if (index < replies.length - 1 && state === ECommandState.Running) {
      state = ECommandState.Done;
    }

    return { text: message.text, state, rows: command.rows };
  });
  let state = newest?.state ?? ECommandState.Done;
  let failure: TOption<string>;
  let retryId: TOption<string>;

  if (failed) {
    state = ECommandState.Failed;
    failure = request?.failure;
    retryId = request?.id;
  }

  return {
    kind: "command",
    key: `command-${cardKey}`,
    header: request?.text ?? `!${newest?.name ?? ""}`,
    state,
    outcome: newest?.outcome,
    lines,
    isFolded: state !== ECommandState.Running && !failed,
    sendState,
    failure,
    retryId,
  };
}

// steps by start, with a thought before each step that began a second or more after every earlier
// one had ended, and thinking last when isThinking and no step runs
export function activityRows(steps: TActivityStep[], isThinking: boolean): TActivityRow[] {
  const rows: TActivityRow[] = [];
  // when the steps so far had all ended, unless one still runs
  let endedAt: TOption<number>;
  let isRunning = false;

  for (const step of [...steps].sort((left, right) => left.startedAt - right.startedAt)) {
    const previousEnd = endedAt;

    if (!isRunning && previousEnd !== undefined) {
      const gap = step.startedAt - previousEnd;

      if (gap >= 1000) {
        rows.push({ kind: "thought", seconds: Math.round(gap / 1000) });
      }
    }

    rows.push({ kind: "step", step });

    if (step.durationMs === undefined) {
      isRunning = true;
    } else if (previousEnd === undefined || step.startedAt + step.durationMs > previousEnd) {
      endedAt = step.startedAt + step.durationMs;
    }
  }

  if (isThinking && steps.length > 0 && !isRunning) {
    rows.push({ kind: "thinking" });
  }

  return rows;
}
