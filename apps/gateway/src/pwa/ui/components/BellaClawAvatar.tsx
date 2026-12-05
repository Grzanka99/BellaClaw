/** @jsxImportSource hono/jsx/dom */
import { Icon } from "./Icon";

export function BellaClawAvatar() {
  return (
    <span class="bellaclaw-avatar">
      <Icon name="smart_toy" filled />
    </span>
  );
}

export function Dot({ label }: { label: string }) {
  return <span class="dot" role="img" aria-label={label} />;
}
