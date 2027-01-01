/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TMention } from "../../model/Mentions";
import type { TMessageImage } from "../../model/Message";
import { strings } from "../../strings";
import { formatDay } from "../components/TimeFormat";
import { ActivityCard } from "./ActivitySteps";
import { pendingSendKey, type TChatRow } from "./ChatRows";
import { CommandCard } from "./CommandCard";
import { Fold } from "./Fold";
import { useLeavingItems } from "./LeavingItems";
import type { TImageLoader } from "./MessageImages";
import { MessageItem, ScheduledRepeat } from "./MessageItem";
import { motionSpec } from "./MotionSpec";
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
  // a new chat's greeting stands at the bottom
  showGreeting?: boolean;
};

// What the list knows of its scroll between draws: whether the reader is at the bottom, the
// content's height, the list's own height and scroll then, the row kept in place and its top then,
// the oldest row, whether the top of the list shows, the rows known, the rows of the last draw, the
// newest of the reader's own sends still pending, the live activity card's height, and by key the
// height each row that arrived starts growing from
type TView = {
  atBottom: boolean;
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
  anchor: TOption<{ row: Element; top: number }>;
  oldestKey: TOption<string>;
  isTopVisible: boolean;
  known: TOption<Set<string>>;
  lastRows: TChatRow[];
  pendingKey: TOption<string>;
  liveHeight: number;
  starts: Map<string, number>;
};

// The conversation, newest at the bottom; rows come newest first. User messages are bubbles,
// assistant replies plain full-width text. The list opens at the bottom and stays there while the
// reader is at the bottom; otherwise it stays put, also when older rows load above, until the
// reader sends something. A card opened or
// closed by a tap keeps its header in place and moves the rows below it, which leaves the bottom.
// A row that arrives at the bottom grows in, and a reply that takes the live card's place grows
// from its height. With showGreeting, a new chat's greeting stands at the bottom and shrinks away
// under the first message. Reaching the oldest row asks for older ones with onLoadOlder; a tapped image
// opens with onOpenImage; a tapped command card folds or unfolds with onToggleCard; a snoozed
// reminder's checkmark marks it done with onReminderDone; a tapped failed send retries with
// onRetry. The list growing shorter, as when the keyboard opens, keeps its bottom row in view. A message id in jumpTo scrolls that message's top to just below the top bars, then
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
  showGreeting = false,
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
    known: undefined,
    lastRows: [],
    pendingKey: undefined,
    liveHeight: 0,
    starts: new Map(),
    loadOlder: onLoadOlder,
  }));
  view.loadOlder = onLoadOlder;
  const ordered = [...rows].reverse();
  const oldestKey = ordered[0]?.key;
  const pendingKey = pendingSendKey(rows);

  noteArrivals(view, rows, showGreeting);
  // the greeting stays while it shrinks away under the first message
  let greetings: boolean[] = [];

  if (showGreeting) {
    greetings = [true];
  }

  const greeting = useLeavingItems(greetings, () => "greeting");

  const remember = (element: HTMLElement) => {
    const live = content.current?.querySelector(":scope > .live-activity");

    if (live instanceof HTMLElement) {
      view.liveHeight = live.offsetHeight;
    }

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

    growIn(content.current, view.starts);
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

          if (row.kind === "activity" && row.isLive) {
            classes += " live-activity";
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
            <div key={row.key} class={classes} data-key={row.key}>
              {item}
            </div>
          );
        })}
        {greeting.map((item) => {
          return (
            <Fold key={item.key} open={item.phase === "shown"} classes="chat-greeting">
              <h2 class="loud">{strings.new_chat_greeting}</h2>
            </Fold>
          );
        })}
      </div>
    </div>
  );
}

// Notes which rows grow in: those that arrive at the bottom after the list first showed rows, not
// older ones loaded above, nor those of its first draw with rows; a new chat's greeting stands for
// its empty first draw. A reply that takes the place of the live activity card starts from that
// card's height; the others from nothing
function noteArrivals(view: TView, rows: TChatRow[], isEmptyChat: boolean) {
  if (rows === view.lastRows) {
    return;
  }

  const known = view.known;

  if (known === undefined) {
    if (rows.length > 0 || isEmptyChat) {
      view.known = new Set(rows.map((row) => row.key));
      view.lastRows = rows;
    }

    return;
  }

  // cards and snoozed reminders end the chat below its newest message; history starts at the
  // newest message known
  let newestKnown = rows.findIndex(
    (row) => known.has(row.key) && row.kind !== "activity" && row.kind !== "snoozed",
  );

  if (newestKnown < 0) {
    newestKnown = rows.length;
  }

  const liveIndex = view.lastRows.findIndex((row) => row.kind === "activity" && row.isLive);
  const live = view.lastRows[liveIndex];
  const isLiveGone = live !== undefined && rows.every((row) => row.key !== live.key);

  rows.slice(0, newestKnown).forEach((row, index) => {
    if (known.has(row.key)) {
      return;
    }

    let start = 0;

    if (isLiveGone && index === liveIndex && row.kind === "item") {
      start = view.liveHeight;
    }

    view.starts.set(row.key, start);
  });

  for (const row of rows) {
    known.add(row.key);
  }

  view.lastRows = rows;
}

// The rows that arrived grow from where they start to their own height with the default spring,
// clipped, fading in with the default effects; one that starts from the live card's height shows
// at once
function growIn(content: HTMLDivElement | null, starts: Map<string, number>) {
  if (content === null || starts.size === 0) {
    return;
  }

  const spatial = motionSpec("--spatial-default");
  const effects = motionSpec("--effects-default");

  for (const row of content.children) {
    if (!(row instanceof HTMLElement) || row.dataset.key === undefined) {
      continue;
    }

    const key = row.dataset.key;
    const start = starts.get(key);

    if (start === undefined) {
      continue;
    }

    starts.delete(key);
    const height = row.offsetHeight;
    row.classList.add("growing");
    row
      .animate([{ height: `${Math.min(start, height)}px` }, { height: `${height}px` }], spatial)
      .finished.then(
        () => row.classList.remove("growing"),
        () => row.classList.remove("growing"),
      );

    if (start === 0) {
      row.animate([{ opacity: 0 }, { opacity: 1 }], effects);
    }
  }
}
