/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { useTimer } from "../components/useTimer";
import { EMPHASIZED } from "./FoldingCard";
import { ResearchDetails } from "./ResearchDetails";
import {
  DoneMeta,
  PhaseLine,
  phaseIcon,
  ResearchArc,
  RunningMeta,
  useElapsedSeconds,
} from "./ResearchHead";
import type { TResearchPillState } from "./ResearchPillState";

// every move of the pill takes this long, on one curve (chat.css), so it reads as one surface
// changing shape
const PILL_MS = 450;

// a swipe past this share of the Done pill's width dismisses it
const DISMISS_SHARE = 0.4;

// The pill's shapes: the strip, the card it unwraps into, and the green Done pill
type TPillForm = "folded" | "open" | "done";

// in: shown; away: folded up, coming or going; gone: not drawn
type TPresence = "in" | "away" | "gone";

type TResearchPillProps = {
  pill: TOption<TResearchPillState>;
  isOpen: boolean;
  onToggle: () => void;
  onCancel: () => void;
  onDismiss: (runId: string) => void;
  onOpenAnswer: (messageId: string) => void;
};

// The research of BellaClaw's or a bot's chat, under the lists' pill (a bot's chat: under its
// bar). Running, a 40 px strip that a tap (onToggle) unwraps,
// while isOpen, into a card floating over the conversation: the bar keeps the strip's height, so
// the chat does not move. Completed, a green pill whose tap opens the answer (onOpenAnswer) and
// that × or a swipe dismisses (onDismiss). It comes and goes folding up. The open card ends above
// the composer; its details scroll within
export function ResearchPill(props: TResearchPillProps) {
  const { pill } = props;
  const slot = useRef<HTMLDivElement>(null);
  // the last pill stays while it folds away
  const [last] = useState<{ pill: TOption<TResearchPillState> }>(() => ({ pill }));
  const [presence, setPresence] = useState<TPresence>(() => {
    if (pill === undefined) {
      return "gone";
    }

    return "in";
  });

  if (pill !== undefined) {
    last.pill = pill;
  }

  const isAbsent = pill === undefined;
  const leaving = useTimer();

  // a pill that comes is drawn folded up first, then unfolds; one that goes folds up, then leaves
  useLayoutEffect(() => {
    if (!isAbsent) {
      if (presence === "gone") {
        setPresence("away");
      } else if (presence === "away") {
        // the folded-up style applies before the move starts
        void slot.current?.offsetHeight;
        setPresence("in");
      }

      return;
    }

    if (presence === "in") {
      setPresence("away");
      return;
    }

    if (presence === "away") {
      leaving.start(PILL_MS, () => setPresence("gone"));

      return () => {
        leaving.stop();
      };
    }
  }, [isAbsent, presence]);

  const shown = pill ?? last.pill;

  if (shown === undefined || presence === "gone") {
    return null;
  }

  return (
    <ResearchSlot
      key={shown.runId}
      {...props}
      pill={shown}
      isAway={presence === "away"}
      slot={slot}
    />
  );
}

// One run's pill. Its parts resize and move between the forms; an open card folds before it turns
// Done. The slot it takes in the bar is the strip's (or the Done pill's): the open card overflows it
function ResearchSlot({
  pill,
  isOpen,
  isAway,
  slot,
  onToggle,
  onCancel,
  onDismiss,
  onOpenAnswer,
}: Omit<TResearchPillProps, "pill"> & {
  pill: TResearchPillState;
  isAway: boolean;
  slot: { current: HTMLDivElement | null };
}) {
  const card = useRef<HTMLDivElement>(null);
  // the running pill stays drawn while an open card folds before it turns Done
  const [lastRunning] = useState<{
    pill: TOption<Extract<TResearchPillState, { kind: "running" }>>;
  }>(() => ({ pill: undefined }));

  if (pill.kind === "running") {
    lastRunning.pill = pill;
  }

  let target: TPillForm = "folded";

  if (pill.kind === "done") {
    target = "done";
  } else if (isOpen) {
    target = "open";
  }

  const [form, setForm] = useState<TPillForm>(target);
  // the card is open or still folding: it overflows the slot and its details show
  const [isUnwrapped, setUnwrapped] = useState(target === "open");
  // the swipe under way; swiped: the last gesture moved the pill
  const [swipe] = useState<{
    current: TOption<{ pointerId: number; startX: number; dx: number }>;
    swiped: boolean;
  }>(() => ({ current: undefined, swiped: false }));
  const folding = useTimer();
  const wrapping = useTimer();

  useEffect(() => {
    if (target === "done" && form === "open") {
      setForm("folded");
      folding.start(PILL_MS, () => setForm("done"));

      return () => {
        folding.stop();
      };
    }

    folding.stop();
    setForm(target);
  }, [target]);

  useEffect(() => {
    if (form === "open") {
      wrapping.stop();
      setUnwrapped(true);
      return;
    }

    wrapping.start(PILL_MS, () => setUnwrapped(false));

    return () => {
      wrapping.stop();
    };
  }, [form]);

  let done: TOption<Extract<TResearchPillState, { kind: "done" }>>;

  if (pill.kind === "done" && form === "done") {
    done = pill;
  }

  let running = lastRunning.pill;

  if (pill.kind === "running") {
    running = pill;
  }

  let startedAt: TOption<number>;

  if (done === undefined) {
    startedAt = running?.startedAt;
  }

  const elapsed = useElapsedSeconds(startedAt);

  let classes = `research-slot ${form}`;

  if (isAway) {
    classes += " away";
  }

  if (!isUnwrapped) {
    classes += " clip";
  }

  const settle = (element: HTMLElement, dx: number) => {
    if (Math.abs(dx) < element.offsetWidth * DISMISS_SHARE) {
      element.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
        duration: 200,
        easing: EMPHASIZED,
      });
      element.style.transform = "";
      return;
    }

    const away = Math.sign(dx) * element.offsetWidth * 1.2;
    element.animate(
      [{ transform: `translateX(${dx}px)` }, { transform: `translateX(${away}px)` }],
      { duration: 200, easing: EMPHASIZED, fill: "forwards" },
    ).onfinish = () => onDismiss(pill.runId);
  };

  let chevronLabel = strings.research_show;

  if (isOpen) {
    chevronLabel = strings.research_hide;
  }

  return (
    <div ref={slot} class={classes}>
      <div
        ref={card}
        class="research-card"
        onPointerDown={(event: PointerEvent) => {
          swipe.swiped = false;

          if (done !== undefined) {
            swipe.current = { pointerId: event.pointerId, startX: event.clientX, dx: 0 };
          }
        }}
        onPointerMove={(event: PointerEvent) => {
          const current = swipe.current;
          const element = card.current;

          if (current === undefined || current.pointerId !== event.pointerId || element === null) {
            return;
          }

          current.dx = event.clientX - current.startX;

          if (Math.abs(current.dx) > 8) {
            swipe.swiped = true;
            element.setPointerCapture(event.pointerId);
          }

          element.style.transform = `translateX(${current.dx}px)`;
        }}
        onPointerUp={() => {
          const current = swipe.current;
          const element = card.current;
          swipe.current = undefined;

          if (current !== undefined && element !== null) {
            settle(element, current.dx);
          }
        }}
        onPointerCancel={() => {
          const current = swipe.current;
          const element = card.current;
          swipe.current = undefined;

          if (current !== undefined && element !== null) {
            settle(element, 0);
          }
        }}
      >
        <div class="research-row">
          <button
            class="research-head"
            type="button"
            aria-expanded={done === undefined && isOpen}
            onClick={() => {
              // a swipe ends in a click, which is no tap
              if (swipe.swiped) {
                return;
              }

              if (done === undefined) {
                onToggle();
              } else if (done.answerMessageId !== undefined) {
                onOpenAnswer(done.answerMessageId);
              }
            }}
          >
            <span class="research-lead">
              <ResearchArc still={running?.phase.kind === "stopping"} />
              <Icon name={phaseIcon(running?.phase)} />
              <span class="research-end">
                <Icon name="check" />
              </span>
            </span>
            <span class="research-text">
              <span class="research-topic">
                <span>{pill.topic}</span>
              </span>
              <span class="research-phase">
                <PhaseLine phase={running?.phase} done={done} />
              </span>
            </span>
            <span class="research-meta">
              {done !== undefined && <DoneMeta done={done} />}
              {done === undefined && (
                <RunningMeta elapsedSeconds={elapsed} sources={running?.sources ?? 0} />
              )}
            </span>
            {done === undefined && (
              <span class="research-chevron" role="img" aria-label={chevronLabel}>
                <Icon name="expand_more" />
              </span>
            )}
          </button>
          {done !== undefined && (
            <button
              class="research-dismiss"
              type="button"
              aria-label={strings.research_dismiss}
              title={strings.research_dismiss}
              onClick={() => onDismiss(pill.runId)}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        {running !== undefined && (
          <div class="research-more">
            <div class="research-more-in">
              <ResearchDetails
                pill={running}
                elapsedSeconds={elapsed}
                isUnwrapped={isUnwrapped}
                onCancel={onCancel}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
