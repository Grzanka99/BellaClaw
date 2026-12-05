/** @jsxImportSource hono/jsx/dom */
import type { Child } from "hono/jsx";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TActivityStep } from "../../model/Message";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import type { TActivityRow } from "./ChatRows";
import { EMPHASIZED, FoldChevron, FoldingCard, ROW_SHOWING } from "./FoldingCard";
import { TypingIndicator } from "./TypingIndicator";

// the icon of a done step, by its tool's name
const TOOL_ICONS: Record<string, string> = {
  "web-search": "travel_explore",
  "web-fetch": "language",
  "delegate-memory": "psychology",
  "delegate-calendar": "calendar_month",
  "delegate-scheduling": "alarm",
  "delegate-automations": "alarm",
  "delegate-settings": "settings",
  "delegate-connector": "hub",
  "resume-connector": "hub",
  "cancel-connector": "hub",
  "delegate-connector-manager": "hub",
};

type TActivityCardProps = {
  rows: TActivityRow[];
  seconds: number;
  isLive: boolean;
  onTap: () => void;
};

// A reply's activity in one card. While isLive it shows the typing dots and its rows as they come;
// done, it folds into the step count and seconds, and a tap unfolds the rows again
export function ActivityCard({ rows, seconds, isLive, onTap }: TActivityCardProps) {
  const [expanded, setExpanded] = useState(false);
  let summary: Child = <TypingIndicator />;

  if (!isLive) {
    const steps = rows.filter((row) => row.kind === "step").length;
    let label = strings.activity_show;

    if (expanded) {
      label = strings.activity_hide;
    }

    summary = (
      <span class="activity-summary">
        <span>{strings.activity_summary(steps, steps, seconds)}</span>
        <FoldChevron expanded={expanded} label={label} />
      </span>
    );
  }

  return (
    <FoldingCard
      open={rows.length > 0 && (isLive || expanded)}
      clickable={!isLive}
      onClick={() => {
        onTap();
        setExpanded(!expanded);
      }}
      header={
        <span class="activity-header">
          <Icon name="auto_awesome" />
          {summary}
        </span>
      }
      body={
        <div class="activity-rows">
          {rows.map((row, index) => (
            <ActivityRowItem key={rowKey(row, index)} row={row} isLive={isLive} />
          ))}
        </div>
      }
    />
  );
}

// a step keeps its key when it ends; the rows only grow at the end
function rowKey(row: TActivityRow, index: number): string {
  if (row.kind === "step") {
    return `${row.step.startedAt}-${row.step.tool}`;
  }

  if (row.kind === "thought") {
    return `thought-${index}`;
  }

  return "thinking";
}

// one row; a row that comes while the card is live grows in
function ActivityRowItem({ row, isLive }: { row: TActivityRow; isLive: boolean }) {
  const element = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const current = element.current;

    if (isLive && current !== null) {
      current.animate([{ height: "0px" }, { height: `${current.offsetHeight}px` }], {
        duration: 300,
        easing: EMPHASIZED,
      });
      current.animate(ROW_SHOWING, { duration: 300, easing: EMPHASIZED });
    }
  }, []);

  let content: Child;

  if (row.kind === "step") {
    content = <StepRow step={row.step} />;
  } else if (row.kind === "thought") {
    content = <span class="activity-thought">{strings.activity_thought(row.seconds)}</span>;
  } else {
    content = (
      <span class="activity-step">
        <span class="step-icon">
          <span class="spinner" />
        </span>
        <span class="activity-step-text">
          <span class="activity-step-label">{strings.activity_thinking}</span>
        </span>
      </span>
    );
  }

  return (
    <div ref={element} class="folding-row">
      {content}
    </div>
  );
}

function StepRow({ step }: { step: TActivityStep }) {
  let icon = <span class="spinner" />;

  if (step.durationMs !== undefined && step.failed) {
    icon = (
      <span class="step-failed" role="img" aria-label={strings.activity_failed}>
        <Icon name="error" />
      </span>
    );
  } else if (step.durationMs !== undefined) {
    icon = <Icon name={TOOL_ICONS[step.tool] ?? "build"} />;
  }

  return (
    <span class="activity-step">
      <span class="step-icon">{icon}</span>
      <span class="activity-step-text">
        <span class="activity-step-label">{step.label}</span>
        {step.detail !== "" && <span class="activity-step-detail">{step.detail}</span>}
      </span>
      {step.durationMs !== undefined && (
        <span class="activity-step-duration">
          {strings.activity_duration(step.durationMs / 1000)}
        </span>
      )}
    </span>
  );
}
