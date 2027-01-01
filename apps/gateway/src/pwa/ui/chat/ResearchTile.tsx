/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useRef, useState } from "hono/jsx/dom";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { useTimer } from "../components/useTimer";
import type { TResearchPhase, TResearchTileState } from "./ResearchTileState";
import { useSwipeDismiss } from "./SwipeDismiss";
import { ThinkingShape } from "./ThinkingShape";

type TDone = Extract<TResearchTileState, { kind: "done" }>;
type TRunning = Extract<TResearchTileState, { kind: "running" }>;

// The research in the live block. Running: the thinking gem, what it does in one word, the time
// so far and a chevron; a tap opens or closes its details (onToggle). Done: green, "Answer" with
// its time and sources; a tap opens the answer (onOpenAnswer), and × or a swipe dismisses it.
// running: the last run shown running, kept while its face fades into the done one
export function ResearchTile({
  pill,
  running,
  isOpen,
  elapsedSeconds,
  onToggle,
  onDismiss,
  onOpenAnswer,
}: {
  pill: TResearchTileState;
  running: TOption<TRunning>;
  isOpen: boolean;
  elapsedSeconds: number;
  onToggle: () => void;
  onDismiss: (runId: string) => void;
  onOpenAnswer: (messageId: string) => void;
}) {
  const tile = useRef<HTMLDivElement>(null);
  let done: TOption<TDone>;

  if (pill.kind === "done") {
    done = pill;
  }

  const swipe = useSwipeDismiss(tile, done !== undefined, () => onDismiss(pill.runId));
  let classes = "live-tile research-tile";

  if (done !== undefined) {
    classes += " done";
  }

  if (isOpen) {
    classes += " open";
  }

  const phase: TOption<TResearchPhase> = running?.phase;

  let chevronLabel = strings.research_show;

  if (isOpen) {
    chevronLabel = strings.research_hide;
  }

  let doneMeta = "";

  if (done !== undefined) {
    doneMeta = `${formatElapsed(done.seconds)}${strings.research_separator}${strings.research_sources(done.sources, done.sources)}`;
  }

  // both faces take the same place, so one fades into the other
  return (
    <div ref={tile} class={classes} {...swipe.handlers}>
      <button
        class="research-face running"
        type="button"
        aria-expanded={String(isOpen)}
        aria-label={chevronLabel}
        inert={done !== undefined}
        onClick={onToggle}
      >
        <ThinkingShape size={28} still={done !== undefined || phase?.kind === "stopping"} />
        <span class="research-word emph">{phaseWord(phase)}</span>
        <span class="research-time">{formatElapsed(elapsedSeconds)}</span>
        <Icon name="expand_more" />
      </button>
      <div class="research-face finished" inert={done === undefined}>
        <button
          class="research-answer"
          type="button"
          onClick={() => {
            // a swipe ends in a click, which is no tap
            if (!swipe.wasSwipe() && done?.answerMessageId !== undefined) {
              onOpenAnswer(done.answerMessageId);
            }
          }}
        >
          <span class="emph">{strings.research_answer}</span>
          <small>{doneMeta}</small>
        </button>
        <button
          class="icon-button"
          type="button"
          aria-label={strings.research_dismiss}
          title={strings.research_dismiss}
          onClick={() => onDismiss(pill.runId)}
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}

// what a running research does now, in one word
function phaseWord(phase: TOption<TResearchPhase>): string {
  if (phase?.kind === "searching") {
    return strings.research_searching;
  }

  if (phase?.kind === "reading") {
    return strings.research_reading;
  }

  if (phase?.kind === "writing") {
    return strings.research_writing;
  }

  if (phase?.kind === "stopping") {
    return strings.research_stopping;
  }

  return strings.research_starting;
}

// "2:14": minutes and seconds
export function formatElapsed(seconds: number): string {
  return strings.research_time(Math.floor(seconds / 60), seconds % 60);
}

// The seconds since startedAt (epoch ms), ticking every second while isTicking, else the last time
// shown; 0 without a start
export function useElapsedSeconds(startedAt: TOption<number>, isTicking: boolean): number {
  const [now, setNow] = useState(Date.now());
  const timer = useTimer();

  useEffect(() => {
    if (startedAt === undefined || !isTicking) {
      timer.stop();
      return;
    }

    const tick = () => {
      const at = Date.now();
      setNow(at);
      timer.start(1_000 - ((((at - startedAt) % 1_000) + 1_000) % 1_000), tick);
    };
    tick();

    return () => {
      timer.stop();
    };
  }, [startedAt, isTicking]);

  if (startedAt === undefined) {
    return 0;
  }

  return Math.max(0, Math.floor((now - startedAt) / 1_000));
}
