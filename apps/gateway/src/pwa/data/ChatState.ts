import type { TOption } from "@bellaclaw/shared";
import { BELLACLAW_CHAT_ID, EChatIcon, isNewChatId, type TBot } from "../model/Chat";
import type { TCommandEntry } from "../model/Commands";
import type { TMention } from "../model/Mentions";
import {
  EAuthor,
  ECommandState,
  ECommandTone,
  ESendState,
  type TActivityStep,
  type TCommandRun,
  type TMessage,
  type TPickedImage,
} from "../model/Message";
import type { TModelChoice } from "../model/Models";
import type { TAgentBody } from "./remote/AgentBodies";
import type {
  TCommandBody,
  TCommandToneBody,
  TConversationBody,
  THistoryRowBody,
  TMediaBody,
} from "./remote/ChatBodies";

export const BELLA = "bella";
export const PLAIN = "plain";
export const AGENT = "agent";

// A conversation's loaded rows, oldest first, synced to revision; nextBefore pages older rows
export type THistory = { rows: THistoryRowBody[]; revision: number; nextBefore: TOption<number> };

// A message sent from this page: Pending until its post is answered, then Stored once accepted or
// Failed; a retry sends it again with the same clientMessageId. Its images show from the picked
// files, in pick order; uploaded holds the answers of the first ones uploaded, so a retry uploads
// only the rest. sentAt: epoch ms
export type TPendingSend = {
  clientMessageId: string;
  text: string;
  model: TOption<TModelChoice>;
  sentAt: number;
  images: TPickedImage[];
  uploaded: TMediaBody[];
  state: ESendState;
  failure: TOption<string>;
};

// Everything ChatRepository holds for the signed-in session, in memory only. generation changes
// with every session; a network answer applies only to the generation that asked for it.
// conversations: the server's list; isListLoaded: whether it was read once; histories: by
// conversation key; replies: `reply` events by conversation key, shown once, kept for the
// session; steps: the steps of the reply in progress, by conversation key, then by step id in the
// order they came. conversations also holds the chats created since the list was read; pending: the
// sends not yet in history, by conversation key, oldest first; createdChats: new chat ids whose
// first send created their chat, to its conversation key; commands and mentions: the command
// catalog and the contacts to mention as last read, empty until read
export type TChatState = {
  generation: number;
  conversations: TConversationBody[];
  isListLoaded: boolean;
  histories: ReadonlyMap<string, THistory>;
  pending: ReadonlyMap<string, TPendingSend[]>;
  replies: ReadonlyMap<string, TMessage[]>;
  typing: ReadonlySet<string>;
  steps: ReadonlyMap<string, ReadonlyMap<string, TActivityStep>>;
  isStreamOpen: boolean;
  createdChats: ReadonlyMap<string, string>;
  commands: TCommandEntry[];
  mentions: TMention[];
};

export function emptyChatState(generation: number): TChatState {
  return {
    generation,
    conversations: [],
    isListLoaded: false,
    histories: new Map(),
    pending: new Map(),
    replies: new Map(),
    typing: new Set(),
    steps: new Map(),
    isStreamOpen: false,
    createdChats: new Map(),
    commands: [],
    mentions: [],
  };
}

// the listed conversation key, or undefined while the list has none
export function conversationOf(state: TChatState, key: string): TOption<TConversationBody> {
  return state.conversations.find((conversation) => conversation.conversationKey === key);
}

// whether the listed conversation key is BellaClaw's or a bot's: the chats with research and commands
export function isAssistantChat(state: TChatState, key: string): boolean {
  const kind = conversationOf(state, key)?.kind;

  return kind === BELLA || kind === AGENT;
}

// The conversation key of the app's chatId, or undefined while the list has none. A new chat's
// sends are held under its own id until it is created
export function keyOf(state: TChatState, chatId: string): TOption<string> {
  if (isNewChatId(chatId)) {
    return state.createdChats.get(chatId) ?? chatId;
  }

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

// the bot of the agent's conversation key, named name, with its settings
export function toBot(key: string, name: string, settings: TAgentBody): TBot {
  return {
    kind: "bot",
    id: key,
    name,
    icon: settings.icon,
    description: settings.description,
    instructions: settings.instructions,
    model: {
      providerId: settings.model.provider,
      model: settings.model.model,
      effort: settings.model.effort,
    },
  };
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
    pending: withoutEntry(state.pending, key),
    replies: withoutEntry(state.replies, key),
    typing,
    steps: withoutEntry(state.steps, key),
  };
}

// History, replies and accepted sends by time, then the sends the server has not accepted. A reply
// to a command stands in for the run's stored reply row, which holds only its outcome. In
// BellaClaw's chat and a bot's a send of a catalog command is a pending run of it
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

  let catalog: TCommandEntry[] = [];

  if (isAssistantChat(state, key)) {
    catalog = state.commands;
  }

  const sends = (state.pending.get(key) ?? []).map((send) => sendMessage(send, chatId, catalog));
  const accepted = sends.filter((send) => send.sendState === ESendState.Stored);
  const sending = sends.filter((send) => send.sendState !== ESendState.Stored);

  return [
    ...[...rows, ...chatReplies, ...accepted].sort((left, right) => left.sentAt - right.sentAt),
    ...sending,
  ];
}

// A send as a row; one whose first word is a command of commands is a run of it until history has
// the send
function sendMessage(send: TPendingSend, chatId: string, commands: TCommandEntry[]): TMessage {
  const word = send.text.split(/\s/, 1)[0] ?? "";
  const name = word.slice(1).toLowerCase();
  let command: TOption<TCommandRun>;

  if (word.startsWith("!") && commands.some((entry) => entry.name === name)) {
    command = {
      runId: `pending-${send.clientMessageId}`,
      name,
      state: ECommandState.Running,
      outcome: undefined,
      rows: [],
    };
  }

  const images: TMessage["images"] = send.images.map((image) => ({
    mediaId: undefined,
    mimeType: image.mimeType,
    local: image.file,
  }));

  return {
    id: send.clientMessageId,
    chatId,
    author: EAuthor.User,
    text: send.text,
    sentAt: send.sentAt,
    images,
    sendState: send.state,
    failure: send.failure,
    steps: [],
    scheduled: false,
    finishedList: undefined,
    doneReminder: undefined,
    command,
    clientMessageId: send.clientMessageId,
  };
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
      local: undefined,
    })),
    sendState: ESendState.Stored,
    failure: undefined,
    steps: (row.steps ?? []).map((step) => ({ ...step })),
    scheduled: row.scheduled,
    finishedList: row.listFinished,
    doneReminder: row.reminderDone?.title,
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
