/** @jsxImportSource hono/jsx/dom */
import type { TAccountError } from "../../model/Account";
import { strings } from "../../strings";
import { accountErrorText } from "./AccountErrors";
import { OutlinedButton, Spinner } from "./Buttons";

// a screen's content until its settings first arrive
export function LoadingContent() {
  return (
    <div class="load-state">
      <Spinner />
    </div>
  );
}

// why a screen's settings did not load, and Retry
export function LoadFailedContent({
  error,
  onRetry,
}: {
  error: TAccountError;
  onRetry: () => void;
}) {
  return (
    <div class="load-state failed">
      <h2 class="title-medium">{strings.settings_load_failed}</h2>
      <p class="body-medium muted">{accountErrorText(error)}</p>
      <OutlinedButton text={strings.action_retry} onClick={onRetry} />
    </div>
  );
}
