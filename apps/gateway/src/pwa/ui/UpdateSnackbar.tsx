/** @jsxImportSource hono/jsx/dom */
import { webStrings } from "../webStrings";
import type { AppUpdate } from "./AppUpdate";
import { useStateValue } from "./components/useStateValue";

export function UpdateSnackbar({ update }: { update: AppUpdate }) {
  const isReady = useStateValue(update.isReady);

  if (!isReady) {
    return null;
  }

  return (
    <output class="snackbar">
      <span class="body-medium">{webStrings.update_ready}</span>
      <button class="snackbar-action" type="button" onClick={() => update.reload()}>
        {webStrings.action_reload}
      </button>
    </output>
  );
}
