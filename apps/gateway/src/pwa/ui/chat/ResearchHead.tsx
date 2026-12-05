/** @jsxImportSource hono/jsx/dom */
import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useEffect, useState } from "hono/jsx/dom";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { useTimer } from "../components/useTimer";
import type { TResearchPhase, TResearchPillState } from "./ResearchPillState";

// The research pill's head: its ring, phase line and meta, and the elapsed time they show.

type TDone = Extract<TResearchPillState, { kind: "done" }>;

// "2:14": minutes and seconds
export function formatElapsed(seconds: number): string {
  return strings.research_time(Math.floor(seconds / 60), seconds % 60);
}

// The seconds since startedAt (epoch ms), ticking every second; 0 without a start
export function useElapsedSeconds(startedAt: TOption<number>): number {
  const [now, setNow] = useState(Date.now());
  const timer = useTimer();

  useEffect(() => {
    if (startedAt === undefined) {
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
  }, [startedAt]);

  if (startedAt === undefined) {
    return 0;
  }

  return Math.max(0, Math.floor((now - startedAt) / 1_000));
}

// A search query, in quotes and italic
export function Query({ text }: { text: string }) {
  return <span class="research-query">{strings.research_quoted(text)}</span>;
}

// Elapsed time and sources read, as on the strip: "2:14 · 7" and a page
export function RunningMeta({
  elapsedSeconds,
  sources,
}: {
  elapsedSeconds: number;
  sources: number;
}) {
  return (
    <span class="research-meta-running">
      {strings.research_meta(formatElapsed(elapsedSeconds), sources)}
      <Icon name="article" />
    </span>
  );
}

// The total time, bold, and the sources read: "6:40 · 9 sources"
export function DoneMeta({ done }: { done: TDone }) {
  return (
    <span class="research-meta-done">
      <b>{formatElapsed(done.seconds)}</b>
      {strings.research_separator}
      {strings.research_sources(done.sources, done.sources)}
    </span>
  );
}

// The phase line: the phase in bold and what it works on; once done, that the answer is posted
export function PhaseLine({
  phase,
  done,
}: {
  phase: TOption<TResearchPhase>;
  done: TOption<TDone>;
}) {
  if (done !== undefined) {
    return <>{strings.research_answer_posted}</>;
  }

  let word = strings.research_starting;
  let detail: Child = null;

  if (phase?.kind === "searching") {
    word = strings.research_searching;
    detail = <Query text={phase.query} />;
  } else if (phase?.kind === "reading") {
    word = strings.research_reading;
    detail = phase.site;
  } else if (phase?.kind === "writing") {
    word = strings.research_writing;
    detail = strings.research_the_answer;
  } else if (phase?.kind === "stopping") {
    word = strings.research_stopping;
  }

  return (
    <>
      <b>{word}</b>
      {detail !== null && " "}
      {detail}
    </>
  );
}

// The icon at the ring's centre: what the research does now
export function phaseIcon(phase: TOption<TResearchPhase>): string {
  if (phase?.kind === "searching") {
    return "search";
  }

  if (phase?.kind === "reading") {
    return "article";
  }

  if (phase?.kind === "writing") {
    return "edit_note";
  }

  if (phase?.kind === "stopping") {
    return "stop_circle";
  }

  return "travel_explore";
}

// A ring with a turning arc; still, a grey ring that does not turn. It keeps to its box's size
export function ResearchArc({ still }: { still: boolean }) {
  let classes = "research-arc";

  if (still) {
    classes += " still";
  }

  return <span class={classes} />;
}
