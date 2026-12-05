/** @jsxImportSource hono/jsx/dom */
import { strings } from "../../strings";

// three pulsing dots: the assistant is at work
export function TypingIndicator() {
  return (
    <span class="typing-indicator" role="img" aria-label={strings.typing}>
      <span />
      <span />
      <span />
    </span>
  );
}
