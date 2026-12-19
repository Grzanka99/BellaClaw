/** @jsxImportSource hono/jsx/dom */

import type { TOption } from "@bellaclaw/shared";
import type { Child } from "hono/jsx";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type { TActivityStep } from "../../model/Message";
import { strings } from "../../strings";
import { Icon } from "../components/Icon";
import { formatTime } from "../components/TimeFormat";
import type { TActivityRow } from "./ChatRows";
import { EMPHASIZED, FoldChevron, FoldingCard, ROW_SHOWING } from "./FoldingCard";
import { TypingIndicator } from "./TypingIndicator";

type TActivityCardProps = {
  rows: TActivityRow[];
  seconds: number;
  sentAt: TOption<number>;
  isLive: boolean;
  onTap: () => void;
};

// A reply's activity in one card, folded until tapped. While isLive its header shows the typing dots
// and its rows come as they happen; done, the header shows the step count and seconds
export function ActivityCard({ rows, seconds, sentAt, isLive, onTap }: TActivityCardProps) {
  const [expanded, setExpanded] = useState(false);
  let label = strings.activity_show;

  if (expanded) {
    label = strings.activity_hide;
  }

  let status: Child = <TypingIndicator />;

  if (!isLive) {
    const steps = rows.filter((row) => row.kind === "step").length;
    status = (
      <span>
        {strings.activity_summary(steps, steps, seconds)}
        {sentAt !== undefined && ` · ${formatTime(sentAt)}`}
      </span>
    );
  }

  const summary = (
    <span class="activity-summary">
      {status}
      {isLive && <FoldChevron expanded={expanded} label={label} />}
    </span>
  );

  return (
    <FoldingCard
      open={rows.length > 0 && expanded}
      clickable={true}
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
  let icon: Child = null;

  if (step.durationMs === undefined) {
    icon = <span class="spinner" />;
  } else if (step.failed) {
    icon = (
      <span class="step-failed" role="img" aria-label={strings.activity_failed}>
        <Icon name="error" />
      </span>
    );
  }

  return (
    <span class="activity-step">
      {icon && <span class="step-icon">{icon}</span>}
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
