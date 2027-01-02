/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TMention } from "../../model/Mentions";
import type { TMessageImage } from "../../model/Message";
import { formatDay } from "../components/TimeFormat";
import { ActivityCard } from "./ActivitySteps";
import { pendingSendKey, type TChatRow } from "./ChatRows";
import { CommandCard } from "./CommandCard";
import type { TImageLoader } from "./MessageImages";
import { MessageItem, ScheduledRepeat } from "./MessageItem";
import { SnoozedReminderRow } from "./ReminderCard";

// within this many pixels of the end the list counts as at the bottom
const BOTTOM_SLACK = 2;

type TMessageListProps = {
  rows: TChatRow[];
  onRetry: (messageId: string) => void;
  onToggleCard: (key: string) => void;
  onReminderDone: (id: number) => void;
  onLoadOlder: () => void;
  loader: TImageLoader;
  onOpenImage: (image: TMessageImage) => void;
  mentions: TMention[];
  jumpTo: TOption<string>;
  onJumped: () => void;
};

// What the list knows of its scroll between draws: whether the reader is at the bottom, the
// content's height, the list's own height and scroll then, the row kept in place and its top then,
// the oldest row,
// whether the top of the list shows, the rows of the first draw that had any, which show
// without fading in, and the newest of the reader's own sends still pending
type TView = {
  atBottom: boolean;
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
  anchor: TOption<{ row: Element; top: number }>;
  oldestKey: TOption<string>;
  isTopVisible: boolean;
  firstKeys: TOption<Set<string>>;
  pendingKey: TOption<string>;
};

// The conversation, newest at the bottom; rows come newest first. User messages are bubbles,
// assistant replies plain full-width text. The list opens at the bottom and stays there while the
// reader is at the bottom; otherwise it stays put, also when older rows load above, until the
// reader sends something. A card opened or
// closed by a tap keeps its header in place and moves the rows below it, which leaves the bottom.
// New rows fade in. Reaching the oldest row asks for older ones with onLoadOlder; a tapped image
// opens with onOpenImage; a tapped command card folds or unfolds with onToggleCard; a snoozed
// reminder's checkmark marks it done with onReminderDone; a tapped failed send retries with onRetry. The list growing shorter, as when the keyboard opens, keeps its bottom
// row in view. A message id in jumpTo scrolls that message's top to just below the top bars, then
// onJumped runs
export function MessageList({
  rows,
  onRetry,
  onToggleCard,
  onReminderDone,
  onLoadOlder,
  loader,
  onOpenImage,
  mentions,
  jumpTo,
  onJumped,
}: TMessageListProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [view] = useState<TView & { loadOlder: () => void }>(() => ({
    atBottom: true,
    scrollHeight: 0,
    clientHeight: 0,
    scrollTop: 0,
    anchor: undefined,
    oldestKey: undefined,
    isTopVisible: false,
    firstKeys: undefined,
    pendingKey: undefined,
    loadOlder: onLoadOlder,
  }));
  view.loadOlder = onLoadOlder;
  const ordered = [...rows].reverse();
  const oldestKey = ordered[0]?.key;
  const pendingKey = pendingSendKey(rows);

  if (view.firstKeys === undefined && rows.length > 0) {
    view.firstKeys = new Set(rows.map((row) => row.key));
  }

  const remember = (element: HTMLElement) => {
    view.scrollHeight = element.scrollHeight;
    view.clientHeight = element.clientHeight;
    view.scrollTop = element.scrollTop;
    // the top bar covers the top of the list
    const bounds = element.getBoundingClientRect();
    const viewTop =
      bounds.top +
      (Number.parseFloat(getComputedStyle(element).getPropertyValue("--chat-header-height")) || 0);
    view.anchor = undefined;

    // the first row that starts in view below the bar, else the one that shows under it
    for (const row of content.current?.children ?? []) {
      const box = row.getBoundingClientRect();

      if (box.bottom > viewTop && view.anchor === undefined) {
        view.anchor = { row, top: box.top };
      }

      if (box.top >= bounds.bottom) {
        break;
      }

      if (box.top >= viewTop) {
        view.anchor = { row, top: box.top };
        break;
      }
    }
  };

  // at the bottom it stays there; older rows loaded above keep what shows in place. The reader's
  // own new send brings the list to the bottom
  useLayoutEffect(() => {
    const element = scroller.current;
    const sentinel = top.current;

    if (element === null || sentinel === null) {
      return;
    }

    const isOlder = oldestKey !== view.oldestKey;

    if (pendingKey !== undefined && pendingKey !== view.pendingKey) {
      view.atBottom = true;
    }

    view.pendingKey = pendingKey;

    if (view.atBottom) {
      element.scrollTop = element.scrollHeight;
    } else if (isOlder) {
      element.scrollTop = view.scrollTop + element.scrollHeight - view.scrollHeight;
    }

    view.oldestKey = oldestKey;
    remember(element);
    // measured now: what the observer saw last can be of the rows before this draw
    view.isTopVisible =
      sentinel.getBoundingClientRect().bottom > element.getBoundingClientRect().top;

    if (isOlder && view.isTopVisible) {
      view.loadOlder();
    }
  }, [rows]);

  // a row or the window changing size keeps the bottom in view while the reader is there, and the
  // first row in view in place otherwise, also while images above it load; the list itself growing
  // shorter keeps its bottom edge in place instead. The top of the list showing asks for older rows
  useEffect(() => {
    const element = scroller.current;
    const inner = content.current;
    const sentinel = top.current;

    if (element === null || inner === null || sentinel === null) {
      return;
    }

    const resizes = new ResizeObserver(() => {
      const anchor = view.anchor;

      if (view.atBottom) {
        element.scrollTop = element.scrollHeight;
      } else if (element.clientHeight < view.clientHeight) {
        element.scrollTop += view.clientHeight - element.clientHeight;
      } else if (anchor?.row.isConnected) {
        element.scrollTop += anchor.row.getBoundingClientRect().top - anchor.top;
      }

      remember(element);
    });
    resizes.observe(element);
    // the border box: the composer and the bars change only the content's padding
    resizes.observe(inner, { box: "border-box" });
    const tops = new IntersectionObserver(
      (entries) => {
        view.isTopVisible = entries.some((entry) => entry.isIntersecting);

        if (view.isTopVisible) {
          view.loadOlder();
        }
      },
      { root: element },
    );
    tops.observe(sentinel);

    return () => {
      resizes.disconnect();
      tops.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = scroller.current;

    if (jumpTo === undefined || element === null) {
      return;
    }

    const index = ordered.findIndex((row) => row.kind === "item" && row.message.id === jumpTo);
    // the first child is the top sentinel
    const target = content.current?.children[index + 1];

    if (index >= 0 && target !== undefined) {
      const viewTop =
        element.getBoundingClientRect().top +
        (Number.parseFloat(getComputedStyle(element).getPropertyValue("--chat-header-height")) ||
          0);
      element.scrollTo({
        top: element.scrollTop + target.getBoundingClientRect().top - viewTop,
        behavior: "smooth",
      });
    }

    onJumped();
  }, [jumpTo]);

  // a tapped card opens or closes in place, so the list leaves the bottom; a list that fits on the
  // screen stays at it
  const leaveBottom = () => {
    const element = scroller.current;

    if (element !== null && element.scrollHeight > element.clientHeight) {
      view.atBottom = false;
    }
  };

  return (
    <div
      ref={scroller}
      class="message-list"
      onScroll={() => {
        const element = scroller.current;

        // the list's own scroll to the bottom lands after the content may have grown again: only
        // the reader's scroll moves it from where the list put it
        if (element !== null && element.scrollTop !== view.scrollTop) {
          view.atBottom =
            element.scrollHeight - element.scrollTop - element.clientHeight < BOTTOM_SLACK;
          remember(element);
        }
      }}
    >
      <div ref={content} class="message-list-content">
        <div ref={top} class="message-list-top" />
        {ordered.map((row) => {
          let classes = "message-list-row";

          if (view.firstKeys !== undefined && !view.firstKeys.has(row.key)) {
            classes += " appear";
          }

          let item: Child;

          if (row.kind === "day") {
            item = (
              <div class="day-chip">
                <span>{formatDay(row.day)}</span>
              </div>
            );
          } else if (row.kind === "item" && row.repeat) {
            item = <ScheduledRepeat message={row.message} onTap={leaveBottom} />;
          } else if (row.kind === "item") {
            item = (
              <MessageItem
                message={row.message}
                onRetry={onRetry}
                loader={loader}
                onOpenImage={onOpenImage}
                mentions={mentions}
              />
            );
          } else if (row.kind === "activity") {
            item = (
              <ActivityCard
                rows={row.rows}
                seconds={row.seconds}
                sentAt={row.sentAt}
                isLive={row.isLive}
                onTap={leaveBottom}
              />
            );
          } else if (row.kind === "snoozed") {
            item = <SnoozedReminderRow reminder={row.reminder} onDone={onReminderDone} />;
          } else {
            item = (
              <CommandCard
                card={row}
                onToggle={() => {
                  leaveBottom();
                  onToggleCard(row.key);
                }}
                onRetry={onRetry}
              />
            );
          }

          return (
            <div key={row.key} class={classes}>
              {item}
            </div>
          );
        })}
      </div>
    </div>
  );
}
