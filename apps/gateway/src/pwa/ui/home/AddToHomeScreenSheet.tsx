/** @jsxImportSource hono/jsx/dom */
import { webStrings } from "../../webStrings";
import { OutlinedButton } from "../components/Buttons";
import { Icon } from "../components/Icon";

type TSheetProps = { onNotNow: () => void; onGotIt: () => void };

// Safari on iPhone has no install prompt, so the app explains the steps itself
export function AddToHomeScreenSheet({ onNotNow, onGotIt }: TSheetProps) {
  return (
    <div class="sheet-scrim">
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="home-screen-title">
        <span class="sheet-handle" />
        <h2 class="headline-small" id="home-screen-title">
          {webStrings.home_screen_title}
        </h2>
        <p class="body-medium muted">{webStrings.home_screen_text}</p>
        <ol class="sheet-steps">
          <li>
            <span class="step-number">1</span>
            <span class="body-large">
              {webStrings.home_screen_step_share_before} <Icon name="ios_share" size="small" />{" "}
              {webStrings.home_screen_step_share_after}
            </span>
          </li>
          <li>
            <span class="step-number">2</span>
            <span class="body-large">
              {webStrings.home_screen_step_add_before}{" "}
              <strong>{webStrings.home_screen_step_add}</strong>
            </span>
          </li>
          <li>
            <span class="step-number">3</span>
            <span class="body-large">{webStrings.home_screen_step_open}</span>
          </li>
        </ol>
        <div class="sheet-actions">
          <OutlinedButton text={webStrings.action_not_now} onClick={onNotNow} />
          <button class="button filled" type="button" onClick={onGotIt}>
            {webStrings.action_got_it}
          </button>
        </div>
      </section>
    </div>
  );
}
