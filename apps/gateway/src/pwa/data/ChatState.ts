import type { TOption } from "@bellaclaw/shared";
import { BELLACLAW_CHAT_ID, EChatIcon } from "../model/Chat";
import {
  EAuthor,
  ECommandState,
  ECommandTone,
  type TActivityStep,
  type TCommandRun,
  type TMessage,
} from "../model/Message";
import type {
  TCommandBody,
  TCommandToneBody,
  TConversationBody,
  THistoryRowBody,
} from "./remote/ChatBodies";

export const BELLA = "bella";

// A conversation's loaded rows, oldest first, synced to revision; nextBefore pages older rows
export type THistory = { rows: THistoryRowBody[]; revision: number; nextBefore: TOption<number> };

// Everything ChatRepository holds for the signed-in session, in memory only. generation changes
// with every session; a network answer applies only to the generation that asked for it.
// conversations: the server's list; isListLoaded: whether it was read once; histories: by
// conversation key; replies: `reply` events by conversation key, shown once, kept for the
// session; steps: the steps of the reply in progress, by conversation key, then by step id in the
// order they came
export type TChatState = {
  generation: number;
  conversations: TConversationBody[];
  isListLoaded: boolean;
  histories: ReadonlyMap<string, THistory>;
  replies: ReadonlyMap<string, TMessage[]>;
  typing: ReadonlySet<string>;
  steps: ReadonlyMap<string, ReadonlyMap<string, TActivityStep>>;
  isStreamOpen: boolean;
};

export function emptyChatState(generation: number): TChatState {
  return {
    generation,
    conversations: [],
    isListLoaded: false,
    histories: new Map(),
    replies: new Map(),
    typing: new Set(),
    steps: new Map(),
    isStreamOpen: false,
  };
}

// the listed conversation key, or undefined while the list has none
export function conversationOf(state: TChatState, key: string): TOption<TConversationBody> {
  return state.conversations.find((conversation) => conversation.conversationKey === key);
}

// the conversation key of the app's chatId, or undefined while the list has none
export function keyOf(state: TChatState, chatId: string): TOption<string> {
  if (chatId === BELLACLAW_CHAT_ID) {
    return state.conversations.find((conversation) => conversation.kind === BELLA)?.conversationKey;
  }

  return conversationOf(state, chatId)?.conversationKey;
}

// The app's chat id of a conversation: the Bella conversation is always BELLACLAW_CHAT_ID
export function chatIdOf(conversation: TConversationBody): string {
  if (conversation.kind === BELLA) {
    return BELLACLAW_CHAT_ID;
  }

  return conversation.conversationKey;
}

// map with key set to value
export function withEntry<K, V>(map: ReadonlyMap<K, V>, key: K, value: V): Map<K, V> {
  const next = new Map(map);
  next.set(key, value);

  return next;
}

// map without key
export function withoutEntry<K, V>(map: ReadonlyMap<K, V>, key: K): Map<K, V> {
  const next = new Map(map);
  next.delete(key);

  return next;
}

export function withoutConversation(state: TChatState, key: string): TChatState {
  const typing = new Set(state.typing);
  typing.delete(key);

  return {
    ...state,
    conversations: state.conversations.filter(
      (conversation) => conversation.conversationKey !== key,
    ),
    histories: withoutEntry(state.histories, key),
    replies: withoutEntry(state.replies, key),
    typing,
    steps: withoutEntry(state.steps, key),
  };
}

// History and replies by time. A reply to a command stands in for the run's stored reply row,
// which holds only its outcome
export function messagesOf(state: TChatState, chatId: string): TMessage[] {
  const key = keyOf(state, chatId);

  if (key === undefined) {
    return [];
  }

  const chatReplies = state.replies.get(key) ?? [];
  const repliedRuns = new Set<string>();

  for (const reply of chatReplies) {
    if (reply.command !== undefined) {
      repliedRuns.add(reply.command.runId);
    }
  }

  const rows = (state.histories.get(key)?.rows ?? [])
    .map((row) => toMessage(row, chatId))
    .filter(
      (row) =>
        row.author === EAuthor.User ||
        row.command === undefined ||
        !repliedRuns.has(row.command.runId),
    );

  return [...rows, ...chatReplies].sort((left, right) => left.sentAt - right.sentAt);
}

export function toMessage(row: THistoryRowBody, chatId: string): TMessage {
  let author = EAuthor.Assistant;

  if (row.author === "user") {
    author = EAuthor.User;
  }

  let command: TOption<TCommandRun>;

  if (row.command !== undefined) {
    command = toRun(row.command);
  }

  return {
    id: String(row.id),
    chatId,
    author,
    text: row.text,
    sentAt: row.createdAt,
    images: (row.images ?? []).map((image) => ({
      mediaId: image.mediaId,
      mimeType: image.mimeType,
    })),
    steps: (row.steps ?? []).map((step) => ({ ...step })),
    scheduled: row.scheduled,
    finishedList: row.listFinished,
    command,
    clientMessageId: row.clientMessageId,
  };
}

const COMMAND_STATES: Record<TCommandBody["state"], ECommandState> = {
  running: ECommandState.Running,
  done: ECommandState.Done,
  failed: ECommandState.Failed,
};

const COMMAND_TONES: Record<TCommandToneBody, ECommandTone> = {
  neutral: ECommandTone.Neutral,
  good: ECommandTone.Good,
  warning: ECommandTone.Warning,
  bad: ECommandTone.Bad,
};

export function toRun(command: TCommandBody): TCommandRun {
  return {
    runId: command.runId,
    name: command.name,
    state: COMMAND_STATES[command.state],
    outcome: command.outcome,
    rows: (command.rows ?? []).map((row) => {
      let status: TOption<{ label: string; tone: ECommandTone }>;

      if (row.status !== undefined) {
        status = { label: row.status.label, tone: COMMAND_TONES[row.status.tone] };
      }

      return { title: row.title, status, detail: row.detail };
    }),
  };
}

const ICONS = Object.values(EChatIcon);

// Derived from the key, so it stays the same across starts and matches the Android app's choice:
// Java's String.hashCode, then floorMod.
export function iconOf(conversationKey: string): EChatIcon {
  let hash = 0;

  for (let index = 0; index < conversationKey.length; index++) {
    hash = (Math.imul(hash, 31) + conversationKey.charCodeAt(index)) | 0;
  }

  const icon: TOption<EChatIcon> = ICONS[((hash % ICONS.length) + ICONS.length) % ICONS.length];

  return icon ?? EChatIcon.Code;
}
