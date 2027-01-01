/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useRef, useState } from "hono/jsx/dom";
import type { TAppContainer } from "../../AppContainer";
import { BELLACLAW_CHAT_ID, newChatId } from "../../model/Chat";
import { ChatScreen } from "../chat/ChatScreen";
import { ChatState } from "../chat/ChatState";
import { useBackCloses } from "../components/useBackCloses";
import { useStateValue } from "../components/useStateValue";
import { AddToHomeScreenSheet } from "../home/AddToHomeScreenSheet";
import { HomeDrawer } from "../home/HomeDrawer";
import type { HomeState } from "../home/HomeState";
import { historyIndex, newEntryId } from "./Navigator";

// The main screen's own Back steps, on its history index: "chat" while a plain chat is in front,
// "open" while the drawer is open, in that order
const DRAWER_KEY = "drawer";
// drags from this close to a side belong to the browser's or the system's Back
const EDGE_PX = 24;
// how far a touch moves before it is a drag, and which way
const SLOP_PX = 10;
// 125 dp/s, Android's fling for the drawer, in px/ms
const FLING_PX_PER_MS = 0.125;
// a last move older than this at release is no fling
const STALE_MS = 50;

type TFrontChat = { id: number; chatId: string; state: ChatState };

type TDrawerHostProps = {
  container: TAppContainer;
  home: HomeState;
  // the main screen is the one showing
  isOnTop: boolean;
  // from a tapped notification: put in front with the drawer closed, then reported opened
  chatToOpen: TOption<string>;
  onOpenSettings: () => void;
  onOpenList: (listId: string) => void;
  onNewBot: () => void;
  onOpenBotSettings: (chatId: string) => void;
};

function stepOf(state: unknown): unknown {
  if (typeof state === "object" && state !== null && DRAWER_KEY in state) {
    return state[DRAWER_KEY];
  }

  return undefined;
}

// a touch on target belongs to the text: some is selected, or it moves the cursor of the composer
function isTextGesture(target: EventTarget): boolean {
  if (getSelection()?.isCollapsed === false) {
    return true;
  }

  const field = document.activeElement;

  return (
    field instanceof HTMLElement &&
    field.isContentEditable &&
    target instanceof Node &&
    field.contains(target)
  );
}

// The main screen: the chat in front, the drawer underneath. Opening pushes the chat off to the
// end while the drawer grows to full size and fades in; closing runs it back. BellaClaw is in front at start, and
// a plain chat put in front is a Back step over it, as the open drawer is over the chat: Back
// closes the drawer, then goes from a plain chat to BellaClaw. A horizontal drag nothing inside
// takes moves both layers with the finger, unless it starts at a side's edge, which belongs to
// Back, or selects text; on release the drawer settles by fling or by passing halfway. A touch on
// the moving layers holds them, and a drag takes them on from there
export function DrawerHost({
  container,
  home,
  isOnTop,
  chatToOpen,
  onOpenSettings,
  onOpenList,
  onNewBot,
  onOpenBotSettings,
}: TDrawerHostProps) {
  const { chats, lists, research, reminders, settings, install, notificationAsk } = container;
  const host = useRef<HTMLDivElement>(null);
  const chatEntry = (chatId: string): TFrontChat => ({
    id: newEntryId(),
    chatId,
    state: new ChatState({ chats, lists, research, reminders, settings, chatId }),
  });
  const [front, setFront] = useState<TFrontChat>(() => chatEntry(BELLACLAW_CHAT_ID));
  const [isOpen, setIsOpen] = useState(false);
  // the id the front chat resolved: a new chat's id names the created chat once it is created
  const frontChatId = useStateValue(front.state.chatId);
  const offer = useStateValue(install.uiState);

  // the offscreen composer lets go of focus, and the keyboard goes, as the drawer starts opening
  const startOpening = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    home.refresh();
  };

  const openDrawer = () => {
    startOpening();
    setIsOpen(true);

    if (stepOf(history.state) !== "open") {
      history.pushState({ ...history.state, [DRAWER_KEY]: "open" }, "");
    }
  };

  const closeDrawer = () => {
    setIsOpen(false);

    if (stepOf(history.state) === "open") {
      history.back();
    }
  };

  // puts chatId in front and closes the drawer; the chat already in front stays
  const openChat = (chatId: string) => {
    const isDrawerStep = stepOf(history.state) === "open";
    const isPlainInFront = front.chatId !== BELLACLAW_CHAT_ID;
    setIsOpen(false);

    if (chatId === BELLACLAW_CHAT_ID) {
      let steps = 0;

      if (isDrawerStep) {
        steps += 1;
      }

      if (isPlainInFront) {
        steps += 1;
        setFront(chatEntry(BELLACLAW_CHAT_ID));
      }

      if (steps > 0) {
        history.go(-steps);
      }

      return;
    }

    if (chatId !== frontChatId) {
      setFront(chatEntry(chatId));
    }

    if (isPlainInFront) {
      if (isDrawerStep) {
        history.back();
      }
    } else if (isDrawerStep) {
      history.replaceState({ ...history.state, [DRAWER_KEY]: "chat" }, "");
    } else {
      history.pushState({ ...history.state, [DRAWER_KEY]: "chat" }, "");
    }
  };

  // Back and Forward on the main screen's index: its step says whether the drawer is open, and
  // without one BellaClaw is in front
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (historyIndex(event.state) !== 0) {
        return;
      }

      const step = stepOf(event.state);
      setIsOpen(step === "open");

      if (step === undefined) {
        setFront((current) => {
          if (current.chatId === BELLACLAW_CHAT_ID) {
            return current;
          }

          return chatEntry(BELLACLAW_CHAT_ID);
        });
      }
    };
    window.addEventListener("popstate", onPop);

    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  useEffect(() => {
    if (chatToOpen !== undefined && isOnTop) {
      openChat(chatToOpen);
      container.app.onChatOpened();
    }
  }, [chatToOpen, isOnTop]);

  useBackCloses(offer.showHomeScreenSheet && isOpen && isOnTop, () => install.dismissSheetForNow());

  // the drag's listeners outlive a draw, so they reach the latest state through this
  const [latest] = useState(() => ({ isOpen, openDrawer, closeDrawer, startOpening }));
  Object.assign(latest, { isOpen, openDrawer, closeDrawer, startOpening });

  useEffect(() => {
    const element = host.current;

    if (element === null) {
      return;
    }

    let drag: TOption<{
      x: number;
      y: number;
      from: number;
      progress: number;
      isTaken: boolean;
      lastX: number;
      lastTime: number;
      velocity: number;
    }>;

    // a drag abandoned midway, or a touch that caught the layers and did not drag, lets them go on
    // to the open or closed state from where they are
    const onCancel = () => {
      drag = undefined;
      element.classList.remove("dragging");
      element.style.removeProperty("--drawer-progress");
    };

    // where the chat is now, from 0 (in front) to 1 (pushed off), even halfway through a push
    const progressNow = () => {
      const chat = element.querySelector<HTMLElement>(".drawer-chat");

      if (chat === null || chat.offsetWidth === 0) {
        return 0;
      }

      return new DOMMatrix(getComputedStyle(chat).transform).m41 / chat.offsetWidth;
    };

    const onStart = (event: TouchEvent) => {
      onCancel();
      const touch = event.touches[0];

      if (event.touches.length !== 1 || touch === undefined) {
        return;
      }

      if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX) {
        return;
      }

      // a sheet, the image viewer, tiles that swipe away and content that scrolls sideways keep
      // their own gestures
      for (let node = event.target; node instanceof Element && node !== element; ) {
        const overflow = getComputedStyle(node).overflowX;

        if (
          node.matches(".sheet-scrim, .image-viewer, .list-tile.finished, .research-tile.done") ||
          ((overflow === "auto" || overflow === "scroll") && node.scrollWidth > node.clientWidth)
        ) {
          return;
        }

        node = node.parentElement;
      }

      // a touch on a moving page holds it where it is, and a drag takes it from there
      const from = Math.min(1, Math.max(0, progressNow()));
      let rest = 0;

      if (latest.isOpen) {
        rest = 1;
      }

      if (Math.abs(from - rest) > 0.001) {
        element.classList.add("dragging");
        element.style.setProperty("--drawer-progress", String(from));
      }

      drag = {
        x: touch.clientX,
        y: touch.clientY,
        from,
        progress: from,
        isTaken: false,
        lastX: touch.clientX,
        lastTime: event.timeStamp,
        velocity: 0,
      };
    };

    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];

      if (drag === undefined || touch === undefined) {
        return;
      }

      const dx = touch.clientX - drag.x;
      const dy = touch.clientY - drag.y;

      if (!drag.isTaken) {
        if (Math.abs(dx) <= Math.abs(dy)) {
          if (Math.abs(dy) > SLOP_PX) {
            onCancel();
          }

          return;
        }

        if (Math.abs(dx) < SLOP_PX) {
          return;
        }

        // a long press selects its word only after the touch starts, so this waits for the drag
        if (isTextGesture(touch.target)) {
          onCancel();
          return;
        }

        drag.isTaken = true;
        drag.x = touch.clientX;
        element.classList.add("dragging");

        if (!latest.isOpen) {
          latest.startOpening();
        }
      }

      // a slow drag's moves under the slop went unclaimed, so the browser may no longer let it
      // stop the later ones: the drag follows the finger all the same
      if (event.cancelable) {
        event.preventDefault();
      }

      const elapsed = event.timeStamp - drag.lastTime;

      if (elapsed > 0) {
        drag.velocity = (touch.clientX - drag.lastX) / elapsed;
      }

      drag.lastX = touch.clientX;
      drag.lastTime = event.timeStamp;
      drag.progress = Math.min(
        1,
        Math.max(0, drag.from + (touch.clientX - drag.x) / element.clientWidth),
      );
      element.style.setProperty("--drawer-progress", String(drag.progress));
    };

    const onEnd = (event: TouchEvent) => {
      if (drag?.isTaken !== true) {
        onCancel();
        return;
      }

      let open = drag.progress > 0.5;
      let velocity = drag.velocity;

      // a finger held still before letting go flings nothing
      if (event.timeStamp - drag.lastTime > STALE_MS) {
        velocity = 0;
      }

      if (velocity > FLING_PX_PER_MS) {
        open = true;
      } else if (velocity < -FLING_PX_PER_MS) {
        open = false;
      }

      drag = undefined;
      // the class first, so the layers run from where the finger left them to where they settle
      element.classList.toggle("open", open);
      element.classList.remove("dragging");
      element.style.removeProperty("--drawer-progress");

      if (open) {
        latest.openDrawer();
      } else {
        latest.closeDrawer();
      }
    };

    element.addEventListener("touchstart", onStart, { passive: true });
    element.addEventListener("touchmove", onMove, { passive: false });
    element.addEventListener("touchend", onEnd);
    element.addEventListener("touchcancel", onCancel);

    return () => {
      element.removeEventListener("touchstart", onStart);
      element.removeEventListener("touchmove", onMove);
      element.removeEventListener("touchend", onEnd);
      element.removeEventListener("touchcancel", onCancel);
    };
  }, []);

  let classes = "drawer-host";

  if (isOpen) {
    classes += " open";
  }

  return (
    <div ref={host} class={classes}>
      <div class="drawer-layer" inert={!isOpen}>
        <HomeDrawer
          state={home}
          install={install}
          frontChatId={frontChatId}
          onOpenChat={openChat}
          onNewChat={() => openChat(newChatId())}
          onNewBot={onNewBot}
          onOpenSettings={onOpenSettings}
          onClose={closeDrawer}
        />
      </div>
      <div class="drawer-chat" inert={isOpen}>
        {/* the key is on an element, not on ChatScreen: hono can run an effect twice and lose
            its cleanup, and a chat left subscribed then draws again into its old parent, which
            would put a bare copy of it in front */}
        <div key={front.id} class="drawer-front">
          <ChatScreen
            state={front.state}
            ask={notificationAsk}
            onOpenMenu={openDrawer}
            onChatMissing={() => container.app.onOpenChat(BELLACLAW_CHAT_ID)}
            onOpenList={onOpenList}
            onOpenBotSettings={onOpenBotSettings}
          />
        </div>
      </div>
      {offer.showHomeScreenSheet && isOpen && isOnTop && (
        <AddToHomeScreenSheet
          onNotNow={() => install.dismissSheetForNow()}
          onGotIt={() => install.dismissSheetForGood()}
        />
      )}
    </div>
  );
}
