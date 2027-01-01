/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "hono/jsx/dom";
import type { TTodoList } from "../../model/TodoList";
import { strings } from "../../strings";
import { useBackCloses } from "../components/useBackCloses";
import { useFitViewport } from "../components/useFitViewport";
import { useStateValue } from "../components/useStateValue";
import { AddToHomeScreenSheet } from "../home/AddToHomeScreenSheet";
import type { ChatState } from "./ChatState";
import { BellaClawTopBar, BotTopBar, PlainChatTopBar } from "./ChatTopBars";
import { Composer } from "./Composer";
import { Fold } from "./Fold";
import { useLeavingItems } from "./LeavingItems";
import { LiveBlock } from "./LiveBlock";
import { ImageViewer, type TImageLoader } from "./MessageImages";
import { MessageList } from "./MessageList";
import { ModelPickerPanel, type TModelPickerState } from "./ModelPicker";
import { NotificationAskCard } from "./NotificationAskCard";
import type { NotificationAskState } from "./NotificationAskState";

type TChatScreenProps = {
  state: ChatState;
  // the ask to turn notifications on, under the bar
  ask: NotificationAskState;
  // opens the drawer
  onOpenMenu: () => void;
  // no chat has this screen's id, e.g. a chat deleted meanwhile
  onChatMissing: () => void;
  // opens a list's screen
  onOpenList: (listId: string) => void;
  // opens the settings of the bot on screen
  onOpenBotSettings: (chatId: string) => void;
};

// One chat: its bar, the conversation, which scrolls under it, and the composer over its bottom.
// The bar is frosted glass, and so is what hangs under it: BellaClaw's and a bot's live block
// (BellaClaw's list, the due reminders, a research), or a plain chat's model picker, which opens in
// place. A tap on the Done research tile scrolls to the answer. An image opens full screen, and
// Back closes it, as it closes the model picker. The screen fits the visual viewport, so the composer
// stays above the keyboard, which on iPhone resizes only that viewport. The ask to turn
// notifications on shows under the bar, and on iPhone outside the Home Screen its Turn on opens
// the Add to Home Screen steps
export function ChatScreen({
  state,
  ask,
  onOpenMenu,
  onChatMissing,
  onOpenList,
  onOpenBotSettings,
}: TChatScreenProps) {
  const ui = useStateValue(state.uiState);
  const askUi = useStateValue(ask.uiState);
  const screen = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const loader: TImageLoader = useMemo(() => (mediaId: string) => state.image(mediaId), []);
  const isViewing = ui.viewedImage !== undefined;
  // the open picker, kept while it folds away
  let openPicker: TOption<TModelPickerState>;

  if (ui.isPickerOpen) {
    openPicker = ui.picker;
  }

  const pickerPart = useLeavingItems(partOf(openPicker), () => "picker")[0];
  // the message the Done research pill was tapped to show, until the list scrolled to it
  const [jumpTo, setJumpTo] = useState<TOption<string>>(undefined);

  useEffect(() => state.open(), []);

  useEffect(() => {
    if (ui.isMissing) {
      onChatMissing();
    }
  }, [ui.isMissing]);

  // the conversation starts below the bars it scrolls under and ends above the composer
  useLayoutEffect(() => {
    const element = screen.current;
    const bars = header.current;
    const box = composer.current;

    if (element === null || bars === null || box === null) {
      return;
    }

    const resizes = new ResizeObserver(() => {
      element.style.setProperty("--chat-header-height", `${bars.offsetHeight}px`);
      element.style.setProperty("--chat-composer-height", `${box.offsetHeight}px`);
    });
    resizes.observe(bars);
    resizes.observe(box);

    return () => {
      resizes.disconnect();
    };
  }, []);

  useFitViewport(screen);

  useBackCloses(ui.isPickerOpen, () => state.dismissModelPicker());
  useBackCloses(askUi.isSheetShown, () => ask.closeSheet());

  // the open image is a history entry, so Back closes it
  useEffect(() => {
    if (!isViewing) {
      return;
    }

    history.pushState(history.state, "");
    const onPop = () => state.closeImage();
    window.addEventListener("popstate", onPop, { once: true });

    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, [isViewing]);

  let askCard: Child = null;

  if (askUi.isShown) {
    askCard = (
      <NotificationAskCard
        error={askUi.error}
        onTurnOn={() => ask.turnOn()}
        onNotNow={() => ask.notNow()}
      />
    );
  }

  let bar: Child;

  if (ui.botIcon !== undefined) {
    bar = (
      <BotTopBar
        name={ui.title ?? ""}
        icon={ui.botIcon}
        isStreamOpen={ui.isStreamOpen}
        onOpenMenu={onOpenMenu}
        onOpenSettings={() => onOpenBotSettings(state.chatId.value)}
      />
    );
  } else if (ui.kind === "bellaclaw") {
    bar = <BellaClawTopBar isStreamOpen={ui.isStreamOpen} onOpenMenu={onOpenMenu} />;
  } else {
    bar = (
      <PlainChatTopBar
        title={ui.title ?? strings.new_chat_title}
        picker={ui.picker}
        isPickerOpen={ui.isPickerOpen}
        onOpenMenu={onOpenMenu}
        onToggleModelPicker={() => {
          if (ui.isPickerOpen) {
            state.dismissModelPicker();
          } else {
            state.openModelPicker();
          }
        }}
      />
    );
  }

  let under: Child;
  const picker = pickerPart?.value;

  if (ui.picker === undefined) {
    let lists: TTodoList[] = [];

    if (ui.kind === "bellaclaw") {
      lists = ui.lists;
    }

    under = (
      <LiveBlock
        lists={lists}
        reminders={ui.reminders}
        isRemindersOpen={ui.isRemindersOpen}
        research={ui.research}
        isResearchOpen={ui.isResearchOpen}
        events={{
          onOpenList,
          onDismissList: (list) => state.dismissList(list),
          onToggleReminders: () => state.toggleReminders(),
          onSnoozeReminder: (id) => state.snoozeReminder(id),
          onReminderDone: (id) => state.markReminderDone(id),
          onToggleResearch: () => state.toggleResearch(),
          onCancelResearch: () => state.cancelResearch(),
          onDismissResearch: (runId) => state.dismissResearch(runId),
          onOpenAnswer: setJumpTo,
        }}
      />
    );
  } else if (picker !== undefined) {
    // the picker's content stays while it folds away
    under = (
      <div class="picker-scroll">
        <Fold open={pickerPart?.phase === "shown"} classes="picker-fold">
          <ModelPickerPanel
            state={picker}
            events={{
              onModel: (providerId, model) => state.onPickerModel(providerId, model),
              onEffort: (effort) => state.onPickerEffort(effort),
              onRetry: () => state.retryModelPicker(),
              onDismiss: () => state.dismissModelPicker(),
            }}
          />
        </Fold>
      </div>
    );
  }

  const bars = (
    <div ref={header} class="chat-header">
      {bar}
      {askCard}
      {under}
    </div>
  );

  let placeholder = strings.composer_hint_chat;

  if (ui.kind === "bellaclaw") {
    placeholder = strings.composer_hint_bellaclaw;
  } else if (ui.kind === "bot") {
    placeholder = strings.composer_hint_bot(ui.title ?? "");
  }

  return (
    <div ref={screen} class="screen chat-screen fits-viewport">
      {bars}
      <MessageList
        rows={ui.rows}
        onRetry={(messageId) => state.retry(messageId)}
        onToggleCard={(key) => state.toggleCard(key)}
        onReminderDone={(id) => state.markReminderDone(id)}
        onLoadOlder={() => state.loadOlder()}
        loader={loader}
        onOpenImage={(image) => state.openImage(image)}
        mentions={ui.mentions}
        jumpTo={jumpTo}
        onJumped={() => setJumpTo(undefined)}
        showGreeting={ui.kind === "plain" && ui.isReadyToSend && ui.rows.length === 0}
      />
      <div ref={composer} class="composer">
        <Composer
          draft={ui.draft}
          commands={ui.commands}
          mentions={ui.mentions}
          placeholder={placeholder}
          attachments={ui.attachments}
          attachmentRefusal={ui.attachmentRefusal}
          canSend={ui.canSend}
          onDraftChange={(text) => state.onDraftChange(text)}
          onAttach={(files) => state.onAttach(files)}
          onRemoveAttachment={(index) => state.onRemoveAttachment(index)}
          onSend={() => state.send()}
        />
      </div>
      {askUi.isSheetShown && (
        <AddToHomeScreenSheet
          onNotNow={() => ask.closeSheet()}
          onGotIt={() => {
            ask.closeSheet();
            ask.notNow();
          }}
        />
      )}
      {ui.viewedImage !== undefined && (
        <ImageViewer image={ui.viewedImage} loader={loader} onClose={() => history.back()} />
      )}
    </div>
  );
}

// the picker as the one item of a list while it is open
function partOf(picker: TOption<TModelPickerState>): TModelPickerState[] {
  if (picker === undefined) {
    return [];
  }

  return [picker];
}
