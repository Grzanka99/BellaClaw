/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useEffect, useLayoutEffect, useMemo, useRef } from "hono/jsx/dom";
import { strings } from "../../strings";
import { useStateValue } from "../components/useStateValue";
import type { ChatState } from "./ChatState";
import { BellaClawTopBar, PlainChatTopBar } from "./ChatTopBars";
import { ListPill } from "./ListPill";
import { ImageViewer, type TImageLoader } from "./MessageImages";
import { MessageList } from "./MessageList";

type TChatScreenProps = {
  state: ChatState;
  onBack: () => void;
  // no chat has this screen's id, e.g. a chat deleted meanwhile
  onChatMissing: () => void;
  // opens a list's screen
  onOpenList: (listId: string) => void;
};

// One chat: its bar and the conversation, which scrolls under it. BellaClaw's bar is frosted glass
// and its list pill floats. An image opens full screen, and Back closes it
export function ChatScreen({ state, onBack, onChatMissing, onOpenList }: TChatScreenProps) {
  const ui = useStateValue(state.uiState);
  const screen = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const loader: TImageLoader = useMemo(() => (mediaId: string) => state.image(mediaId), []);
  const isViewing = ui.viewedImage !== undefined;

  useEffect(() => state.open(), []);

  useEffect(() => {
    if (ui.isMissing) {
      onChatMissing();
    }
  }, [ui.isMissing]);

  // the conversation starts below the bars it scrolls under
  useLayoutEffect(() => {
    const element = screen.current;
    const bars = header.current;

    if (element === null || bars === null) {
      return;
    }

    const resizes = new ResizeObserver(() => {
      element.style.setProperty("--chat-header-height", `${bars.offsetHeight}px`);
    });
    resizes.observe(bars);

    return () => {
      resizes.disconnect();
    };
  }, []);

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

  let bars: Child;

  if (ui.kind === "bellaclaw") {
    bars = (
      <div ref={header} class="chat-header">
        <div class="chat-header-glass">
          <BellaClawTopBar isStreamOpen={ui.isStreamOpen} onBack={onBack} />
        </div>
        <ListPill
          lists={ui.lists}
          onOpen={onOpenList}
          onDismiss={(list) => state.dismissList(list)}
        />
      </div>
    );
  } else {
    bars = (
      <div ref={header} class="chat-header plain">
        <PlainChatTopBar title={ui.title ?? strings.new_chat_title} onBack={onBack} />
      </div>
    );
  }

  return (
    <div ref={screen} class="screen chat-screen">
      {bars}
      <MessageList
        rows={ui.rows}
        onToggleCard={(key) => state.toggleCard(key)}
        onLoadOlder={() => state.loadOlder()}
        loader={loader}
        onOpenImage={(image) => state.openImage(image)}
      />
      {ui.viewedImage !== undefined && (
        <ImageViewer image={ui.viewedImage} loader={loader} onClose={() => history.back()} />
      )}
    </div>
  );
}
