import type { TOption } from "@bellaclaw/shared";
import type { ChatRepository } from "../../data/ChatRepository";
import type { ListsRepository } from "../../data/ListsRepository";
import { derived, MutableState, type TState } from "../../data/State";
import type { TChat } from "../../model/Chat";
import {
  EAuthor,
  type TActivityStep,
  type TMessage,
  type TMessageImage,
} from "../../model/Message";
import type { TTodoList } from "../../model/TodoList";
import { activityRows, chatRows, type TChatRow } from "./ChatRows";

const SETTLE_MS = 10_000;

// kind is plain and title undefined while a plain chat waits for the list. rows: the conversation
// newest first, as the bottom-up list lays it out, with a day row above each day's messages, and
// first the live activity card while a reply is in progress. viewedImage: the image open full
// screen. isMissing: no chat has this screen's id; the screen then returns to Home. lists: the
// account's lists for BellaClaw's pill, the one it shows first
export type TChatUiState = {
  kind: TChat["kind"];
  title: TOption<string>;
  rows: TChatRow[];
  isStreamOpen: boolean;
  viewedImage: TOption<TMessageImage>;
  isMissing: boolean;
  lists: TTodoList[];
};

// A reply in progress, or one whose typing ended and whose reply has not shown yet: its card's key
// and its steps, kept once typing ends. newestAtEnd is the newest reply then; another one is this
// turn's. lastAtEnd is the newest message then
type TTurn = {
  key: string;
  steps: TActivityStep[];
  isTyping: boolean;
  newestAtEnd: TOption<string>;
  lastAtEnd: TOption<string>;
};

// the current turn, and the card key of every turn that took steps, by its first step's start;
// count names the next
type TTurns = { current: TOption<TTurn>; keys: ReadonlyMap<number, string>; count: number };

const NO_TURNS: TTurns = { current: undefined, keys: new Map(), count: 0 };

function sameTurn(left: TOption<TTurn>, right: TOption<TTurn>): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }

  return (
    left.key === right.key &&
    left.steps === right.steps &&
    left.isTyping === right.isTyping &&
    left.newestAtEnd === right.newestAtEnd &&
    left.lastAtEnd === right.lastAtEnd
  );
}

function nextTurns(
  turns: TTurns,
  typing: boolean,
  steps: TActivityStep[],
  newestReply: TOption<string>,
  newest: TOption<string>,
): TTurns {
  const current = turns.current;
  let ongoing: TOption<TTurn>;

  if (current !== undefined && (current.isTyping || current.newestAtEnd === newestReply)) {
    ongoing = current;
  }

  // A reconnect's check ends the turn and its replay types again: with no message since, it is the
  // same turn and keeps its card and steps until they come again. After a message it is a new turn
  let running: TOption<TTurn>;

  if (ongoing !== undefined && (ongoing.isTyping || ongoing.lastAtEnd === newest)) {
    running = ongoing;
  }

  let turn: TOption<TTurn>;

  if (typing || steps.length > 0) {
    let kept = steps;

    if (steps.length === 0) {
      kept = running?.steps ?? steps;
    }

    turn = {
      key: running?.key ?? `activity-live-${turns.count}`,
      steps: kept,
      isTyping: true,
      newestAtEnd: undefined,
      lastAtEnd: undefined,
    };
  } else if (ongoing?.isTyping === true) {
    turn = { ...ongoing, isTyping: false, newestAtEnd: newestReply, lastAtEnd: newest };
  } else {
    turn = ongoing;
  }

  const first = turn?.steps[0];
  let keys = turns.keys;

  if (turn !== undefined && first !== undefined && keys.get(first.startedAt) !== turn.key) {
    const next = new Map(keys);
    next.set(first.startedAt, turn.key);
    keys = next;
  }

  let count = turns.count;

  if (turn?.isTyping === true && running === undefined) {
    count += 1;
  }

  // an unchanged turn keeps its object, so the screen draws nothing new
  if (sameTurn(turn, turns.current) && keys === turns.keys && count === turns.count) {
    return turns;
  }

  return { current: turn, keys, count };
}

// One chat's screen.
export class ChatState {
  readonly #chats: ChatRepository;
  readonly #lists: ListsRepository;
  readonly #chatId: string;
  readonly #messages: TState<TMessage[]>;
  readonly #typing: TState<boolean>;
  readonly #steps: TState<TActivityStep[]>;
  // the turns as the stream and history went, and as the screen shows them: an ended turn leaves
  // the screen after settle
  #scanned: TTurns = NO_TURNS;
  readonly #turns = new MutableState<TTurns>(NO_TURNS);
  #settle: TOption<ReturnType<typeof setTimeout>>;
  // the image open full screen, and, by row key, whether each command card the reader tapped is
  // folded
  readonly #local = new MutableState<{
    viewedImage: TOption<TMessageImage>;
    cardFolds: ReadonlyMap<string, boolean>;
  }>({ viewedImage: undefined, cardFolds: new Map() });

  readonly uiState: TState<TChatUiState>;

  constructor(options: { chats: ChatRepository; lists: ListsRepository; chatId: string }) {
    const { chats, lists, chatId } = options;
    this.#chats = chats;
    this.#lists = lists;
    this.#chatId = chatId;
    this.#messages = chats.messages(chatId);
    this.#typing = chats.isTyping(chatId);
    this.#steps = chats.liveSteps(chatId);
    const lookup = chats.chat(chatId);
    const chatRowsState = derived([this.#messages, this.#turns], () => {
      const rows = chatRows(this.#messages.value, this.#turns.value.keys);
      const turn = this.#turns.value.current;

      // once the reply holds the turn's card, the card shows there only
      if (turn === undefined || rows.some((row) => row.key === turn.key)) {
        return rows;
      }

      const live: TChatRow = {
        kind: "activity",
        key: turn.key,
        rows: activityRows(turn.steps, turn.isTyping),
        seconds: 0,
        isLive: true,
      };

      return [live, ...rows];
    });
    this.uiState = derived(
      [lookup, chatRowsState, chats.isStreamOpen, lists.lists, this.#local],
      () => {
        const chat = lookup.value;
        const local = this.#local.value;
        let kind: TChat["kind"] = "plain";
        let title: TOption<string>;

        if (chat.kind === "found") {
          kind = chat.chat.kind;

          if (chat.chat.kind === "plain") {
            title = chat.chat.title;
          }
        }

        // a card the reader tapped keeps their choice; any other folds once its run finishes
        const rows = chatRowsState.value.map((row) => {
          if (row.kind !== "command") {
            return row;
          }

          return { ...row, isFolded: local.cardFolds.get(row.key) ?? row.isFolded };
        });

        return {
          kind,
          title,
          rows,
          isStreamOpen: chats.isStreamOpen.value,
          viewedImage: local.viewedImage,
          isMissing: chat.kind === "missing",
          lists: lists.lists.value ?? [],
        };
      },
    );
  }

  // The screen shows: the chat opens and its history is read; its turns follow the stream. Returns
  // what closes it
  open(): () => void {
    const close = this.#chats.open(this.#chatId);
    const onChange = () => this.#onChange();
    const unsubscribes = [
      this.#typing.subscribe(onChange),
      this.#steps.subscribe(onChange),
      this.#messages.subscribe(onChange),
    ];
    onChange();

    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }

      clearTimeout(this.#settle);
      close();
    };
  }

  // the image mediaId of this chat; undefined when there is none to show now
  image(mediaId: string): Promise<TOption<Blob>> {
    return this.#chats.image(this.#chatId, mediaId);
  }

  openImage(image: TMessageImage) {
    this.#local.update((local) => ({ ...local, viewedImage: image }));
  }

  closeImage() {
    this.#local.update((local) => ({ ...local, viewedImage: undefined }));
  }

  // hides the finished list until it changes again
  dismissList(list: TTodoList) {
    this.#lists.dismiss(list);
  }

  // folds or unfolds the command card key, for as long as this screen lives
  toggleCard(key: string) {
    const card = this.uiState.value.rows.find((row) => row.key === key);

    if (card?.kind !== "command") {
      return;
    }

    this.#local.update((local) => {
      const cardFolds = new Map(local.cardFolds);
      cardFolds.set(key, !card.isFolded);

      return { ...local, cardFolds };
    });
  }

  // the reader reached the oldest loaded row
  loadOlder() {
    this.#chats.loadOlder(this.#chatId);
  }

  // The turn of the chat: from typing on, or a step, to its reply, which typing off comes before. An
  // ended turn waits settle at most for another newest reply
  #onChange() {
    const messages = this.#messages.value;
    const newestReply = messages.findLast((message) => message.author === EAuthor.Assistant)?.id;
    const scanned = nextTurns(
      this.#scanned,
      this.#typing.value,
      this.#steps.value,
      newestReply,
      messages.at(-1)?.id,
    );

    if (scanned === this.#scanned) {
      return;
    }

    this.#scanned = scanned;
    clearTimeout(this.#settle);
    this.#turns.value = scanned;

    if (scanned.current?.isTyping === false) {
      this.#settle = setTimeout(() => {
        this.#turns.value = { ...scanned, current: undefined };
      }, SETTLE_MS);
    }
  }
}
