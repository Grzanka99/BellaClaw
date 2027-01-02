import type { TOption } from "@bellaclaw/shared";
import type { ChatRepository } from "../../data/ChatRepository";
import type { ListsRepository } from "../../data/ListsRepository";
import type { RemindersRepository } from "../../data/RemindersRepository";
import type { ResearchRepository } from "../../data/ResearchRepository";
import type { SettingsRepository } from "../../data/SettingsRepository";
import { derived, MutableState, type TState } from "../../data/State";
import { BELLACLAW_CHAT_ID, type EBotIcon, isNewChatId } from "../../model/Chat";
import type { TCommandEntry } from "../../model/Commands";
import type { TMention } from "../../model/Mentions";
import {
  EAuthor,
  EImageRefusal,
  MAX_PICKED_IMAGES,
  type TActivityStep,
  type TMessage,
  type TMessageImage,
  type TPickedImage,
} from "../../model/Message";
import { EEffort, type TChatProvider, type TModelChoice } from "../../model/Models";
import type { TReminder } from "../../model/Reminder";
import { mapLoadable, type TLoadable } from "../../model/Settings";
import type { TTodoList } from "../../model/TodoList";
import { activityRows, chatRows, type TChatRow } from "./ChatRows";
import type { TModelPickerState } from "./ModelPicker";
import { pickerSelection } from "./PickerSelection";
import { researchTile, type TResearchTileState } from "./ResearchTileState";

const SETTLE_MS = 10_000;

// kind is plain and title undefined while a plain chat waits for the list; a bot's title is its
// name. isNewChat: this is New chat, not created yet, the only chat that opens with the greeting. botIcon: a bot's icon, undefined in any other chat. rows: the conversation newest first,
// as the bottom-up list lays it out, with a day row above each day's messages, the
// live activity card while a reply is in progress, and first a row for each snoozed reminder. viewedImage: the image open full
// screen. isMissing: no chat has this screen's id; BellaClaw's chat then takes its place. lists: the
// account's lists for BellaClaw's list tile, the one it shows first. research: the research tile of
// BellaClaw's or a bot's chat, beside the list tile; undefined when there is none to show.
// isResearchOpen: whether its details are open. reminders: the chat's due reminders not snoozed,
// by first fire: the first one's row leads the live block; isRemindersOpen: whether the reminders
// after the first show their rows too, only while there are two or more. attachments: the picked images, in pick order;
// attachmentRefusal: why the last picked image was not attached, until another pick, a remove or a
// send. picker: the model picker in the bar, open or not; only plain chats have one;
// isPickerOpen: whether it shows under the bar.
// isReadyToSend: the chat's conversation is known and, for a plain chat, its model; until then
// nothing can be sent. commands: the command catalog, in BellaClaw's and a bot's chat; mentions: the
// contacts to mention, in BellaClaw's chat only; both empty until read
export type TChatUiState = {
  kind: "bellaclaw" | "plain" | "bot";
  title: TOption<string>;
  isNewChat: boolean;
  botIcon: TOption<EBotIcon>;
  rows: TChatRow[];
  isStreamOpen: boolean;
  draft: string;
  attachments: TPickedImage[];
  attachmentRefusal: TOption<EImageRefusal>;
  viewedImage: TOption<TMessageImage>;
  picker: TOption<TModelPickerState>;
  isPickerOpen: boolean;
  isMissing: boolean;
  isReadyToSend: boolean;
  canSend: boolean;
  lists: TTodoList[];
  research: TOption<TResearchTileState>;
  isResearchOpen: boolean;
  reminders: TReminder[];
  isRemindersOpen: boolean;
  commands: TCommandEntry[];
  mentions: TMention[];
};

// What only this screen knows: the draft, the picked images and why the last pick was refused, the
// image open full screen, whether the model picker is open, by row key, whether each command card the reader
// tapped is folded, the research run whose details are open, and whether the reader opened the
// reminders' stack
type TLocalState = {
  draft: string;
  attachments: TPickedImage[];
  attachmentRefusal: TOption<EImageRefusal>;
  viewedImage: TOption<TMessageImage>;
  isPickerOpen: boolean;
  cardFolds: ReadonlyMap<string, boolean>;
  openResearch: TOption<string>;
  isRemindersOpen: boolean;
};

// selection made valid for the model list; undefined while the list is not loaded
function validSelection(
  selection: TOption<TModelChoice>,
  chatModels: TLoadable<TChatProvider[]>,
): TOption<TModelChoice> {
  if (chatModels.kind !== "loaded") {
    return undefined;
  }

  return pickerSelection(selection, chatModels.value);
}

// selection, what a send uses, while the list offers it as it is; else undefined, so nothing shows
// as picked
function offeredSelection(
  selection: TOption<TModelChoice>,
  chatModels: TLoadable<TChatProvider[]>,
): TOption<TModelChoice> {
  const valid = validSelection(selection, chatModels);

  if (
    valid?.providerId !== selection?.providerId ||
    valid?.model !== selection?.model ||
    valid?.effort !== selection?.effort
  ) {
    return undefined;
  }

  return valid;
}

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

// One chat's screen. A new chat's screen keeps its new chat id, which names the created chat once
// its first send created it.
export class ChatState {
  readonly #chats: ChatRepository;
  readonly #lists: ListsRepository;
  readonly #research: ResearchRepository;
  readonly #reminders: RemindersRepository;
  // the conversation key of the chat on screen, once the list names it
  readonly #conversationKey: TState<TOption<string>>;
  readonly #settings: SettingsRepository;
  readonly #chatId: string;
  readonly #messages: TState<TMessage[]>;
  readonly #typing: TState<boolean>;
  readonly #steps: TState<TActivityStep[]>;
  // the turns as the stream and history went, and as the screen shows them: an ended turn leaves
  // the screen after settle
  #scanned: TTurns = NO_TURNS;
  readonly #turns = new MutableState<TTurns>(NO_TURNS);
  #settle: TOption<ReturnType<typeof setTimeout>>;
  readonly #local = new MutableState<TLocalState>({
    draft: "",
    attachments: [],
    attachmentRefusal: undefined,
    viewedImage: undefined,
    isPickerOpen: false,
    cardFolds: new Map(),
    openResearch: undefined,
    isRemindersOpen: false,
  });

  readonly uiState: TState<TChatUiState>;
  // the chat on screen: a new chat's id until the chat is created, then its real id
  readonly chatId: TState<string>;

  constructor(options: {
    chats: ChatRepository;
    lists: ListsRepository;
    research: ResearchRepository;
    reminders: RemindersRepository;
    settings: SettingsRepository;
    chatId: string;
  }) {
    const { chats, lists, research, reminders, settings, chatId } = options;
    this.#chats = chats;
    this.#lists = lists;
    this.#research = research;
    this.#reminders = reminders;
    this.#settings = settings;
    this.#chatId = chatId;
    this.#messages = chats.messages(chatId);
    this.#typing = chats.isTyping(chatId);
    this.#steps = chats.liveSteps(chatId);
    const lookup = chats.chat(chatId);
    this.chatId = derived([lookup], () => {
      if (lookup.value.kind === "found") {
        return lookup.value.chat.id;
      }

      return chatId;
    });
    const canSend = chats.canSend(chatId);
    this.#conversationKey = chats.conversationKey(chatId);
    const chatResearch = research.research(this.#conversationKey);

    if (chatId !== BELLACLAW_CHAT_ID) {
      settings.reloadChatModels(false);
    }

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
      [
        lookup,
        chatRowsState,
        chats.isStreamOpen,
        lists.lists,
        chatResearch,
        reminders.reminders,
        this.#conversationKey,
        this.#local,
        canSend,
        settings.settings,
        chats.commands,
        chats.mentions,
      ],
      () => {
        const chat = lookup.value;
        const local = this.#local.value;
        let kind: TChatUiState["kind"] = "plain";
        let title: TOption<string>;
        let botIcon: TOption<EBotIcon>;
        // the chat's own pick, made valid for the model list
        let stored: TOption<TModelChoice>;

        if (chat.kind === "found") {
          const found = chat.chat;

          if (found.kind === "bellaclaw") {
            kind = "bellaclaw";
          } else if (found.kind === "plain") {
            title = found.title;
            stored = found.model;
          } else {
            kind = "bot";
            title = found.name;
            botIcon = found.icon;
          }
        }

        // a card the reader tapped keeps their choice; any other folds once its run finishes
        const rows = chatRowsState.value.map((row) => {
          if (row.kind !== "command") {
            return row;
          }

          return { ...row, isFolded: local.cardFolds.get(row.key) ?? row.isFolded };
        });

        let picker: TOption<TModelPickerState>;

        if (kind === "plain") {
          const chatModels = settings.settings.value.chatModels;
          const selection = offeredSelection(stored, chatModels);
          const providers = mapLoadable(chatModels, (list) =>
            list.filter((provider) => provider.isUsable),
          );
          let efforts: EEffort[] = [];

          if (providers.kind === "loaded") {
            efforts =
              providers.value
                .find((provider) => provider.id === selection?.providerId)
                ?.models.find((model) => model.id === selection?.model)?.efforts ?? [];
          }

          picker = { providers, selection, efforts };
        }

        let commands: TCommandEntry[] = [];
        let mentions: TMention[] = [];
        let pill: TOption<TResearchTileState>;

        if (kind !== "plain") {
          commands = chats.commands.value;
          pill = researchTile(chatResearch.value);
        }

        if (kind === "bellaclaw") {
          mentions = chats.mentions.value;
        }

        const key = this.#conversationKey.value;
        const chatReminders = reminders.reminders.value.filter(
          (reminder) => reminder.conversationKey === key,
        );
        const due = chatReminders.filter((reminder) => !reminder.isSnoozed);
        const snoozed: TChatRow[] = chatReminders
          .filter((reminder) => reminder.isSnoozed)
          .reverse()
          .map((reminder) => ({ kind: "snoozed", key: `reminder-${reminder.id}`, reminder }));

        return {
          kind,
          title,
          isNewChat: isNewChatId(this.#chatId),
          botIcon,
          rows: [...snoozed, ...rows],
          isStreamOpen: chats.isStreamOpen.value,
          draft: local.draft,
          attachments: local.attachments,
          attachmentRefusal: local.attachmentRefusal,
          viewedImage: local.viewedImage,
          picker,
          isPickerOpen: picker !== undefined && local.isPickerOpen,
          isMissing: chat.kind === "missing",
          isReadyToSend: canSend.value,
          canSend: canSend.value && (local.draft.trim() !== "" || local.attachments.length > 0),
          lists: lists.lists.value ?? [],
          research: pill,
          isResearchOpen: pill !== undefined && pill.runId === local.openResearch,
          reminders: due,
          isRemindersOpen: local.isRemindersOpen && due.length > 1,
          commands,
          mentions,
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
      // one due reminder or none closes the stack, so reminders due later show it folded
      this.#reminders.reminders.subscribe(() => {
        if (this.#local.value.isRemindersOpen && this.uiState.value.reminders.length <= 1) {
          this.#local.update((local) => ({ ...local, isRemindersOpen: false }));
        }
      }),
    ];
    onChange();

    return () => {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }

      clearTimeout(this.#settle);
      close();

      // a new chat closed for good without a send keeps no pick
      if (isNewChatId(this.#chatId)) {
        this.#chats.forgetNewChat(this.#chatId);
      }
    };
  }

  onDraftChange(text: string) {
    this.#local.update((local) => ({ ...local, draft: text }));
  }

  // attaches the picked files the server takes after those attached, up to MAX_PICKED_IMAGES; the
  // files past it are dropped. Says why the last file not attached was not
  onAttach(files: Blob[]) {
    const attachments = [...this.#local.value.attachments];
    const kept = files.slice(0, MAX_PICKED_IMAGES - attachments.length);
    let refusal: TOption<EImageRefusal>;

    for (const file of kept) {
      const check = this.#chats.checkImage(file);

      if (check.kind === "ready") {
        attachments.push(check.image);
      } else {
        refusal = check.reason;
      }
    }

    if (kept.length < files.length) {
      refusal = EImageRefusal.TooMany;
    }

    this.#local.update((local) => ({ ...local, attachments, attachmentRefusal: refusal }));
  }

  // removes the attached image at index
  onRemoveAttachment(index: number) {
    this.#local.update((local) => ({
      ...local,
      attachments: local.attachments.filter((_, position) => position !== index),
      attachmentRefusal: undefined,
    }));
  }

  // sends the draft's text and the attached images; one of them is enough
  send() {
    const { draft, attachments } = this.#local.value;

    if (draft.trim() === "" && attachments.length === 0) {
      return;
    }

    if (this.#chats.send(this.#chatId, draft.trim(), attachments)) {
      this.#local.update((local) => ({
        ...local,
        draft: "",
        attachments: [],
        attachmentRefusal: undefined,
      }));
    }
  }

  // shows the rows of the reminders after the first, or folds them back under it
  toggleReminders() {
    const isRemindersOpen = !this.uiState.value.isRemindersOpen;
    this.#local.update((local) => ({ ...local, isRemindersOpen }));
  }

  // marks the reminder id done: its repeats stop
  markReminderDone(id: number) {
    this.#reminders.done(id);
  }

  // hides the reminder id's row until its next fire
  snoozeReminder(id: number) {
    this.#reminders.snooze(id);
  }

  // sends the failed message messageId again
  retry(messageId: string) {
    this.#chats.retry(this.#chatId, messageId);
  }

  // opens the picker in the bar and reads the model list again, and the account's models if they
  // failed
  openModelPicker() {
    this.#settings.reloadChatModels(true);
    this.#local.update((local) => ({ ...local, isPickerOpen: true }));
  }

  // reads the model list again after it failed
  retryModelPicker() {
    this.#settings.reloadChatModels(true);
  }

  // puts model of providerId on the chat; the effort stays if the model supports it
  onPickerModel(providerId: string, model: string) {
    this.#applyPick((selection) => ({
      providerId,
      model,
      effort: selection?.effort ?? EEffort.Medium,
    }));
  }

  // puts effort on the chat's model
  onPickerEffort(effort: EEffort) {
    this.#applyPick((selection) => {
      if (selection === undefined) {
        return undefined;
      }

      return { ...selection, effort };
    });
  }

  dismissModelPicker() {
    this.#local.update((local) => ({ ...local, isPickerOpen: false }));
  }

  // stores change of the picker's selection, undefined while nothing is picked, on the chat, made
  // valid for the model list. With no provider connected nothing is stored
  #applyPick(change: (selection: TOption<TModelChoice>) => TOption<TModelChoice>) {
    const wanted = change(this.uiState.value.picker?.selection);

    if (wanted === undefined) {
      return;
    }

    const next = validSelection(wanted, this.#settings.settings.value.chatModels);

    if (next !== undefined) {
      this.#chats.setModel(this.#chatId, next);
    }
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

  // opens the research tile's details, or folds them
  toggleResearch() {
    const runId = this.uiState.value.research?.runId;

    if (runId === undefined) {
      return;
    }

    this.#local.update((local) => {
      let openResearch: TOption<string> = runId;

      if (local.openResearch === runId) {
        openResearch = undefined;
      }

      return { ...local, openResearch };
    });
  }

  // asks the server to stop the running research
  cancelResearch() {
    const key = this.#conversationKey.value;

    if (key !== undefined) {
      this.#research.cancel(key);
    }
  }

  // hides the research run runId's Answer tile on this page
  dismissResearch(runId: string) {
    const key = this.#conversationKey.value;

    if (key !== undefined) {
      this.#research.dismiss(key, runId);
    }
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
