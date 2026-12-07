/** @jsxImportSource hono/jsx/dom */
import { strings } from "../../strings";
import { webStrings } from "../../webStrings";
import { IconButton } from "../components/Buttons";
import { Icon } from "../components/Icon";

type TInstallCardProps = { onInstall: () => void; onDismiss: () => void };

// Android Chrome's install offer at the top of the drawer
export function InstallCard({ onInstall, onDismiss }: TInstallCardProps) {
  return (
    <section class="install-card">
      <div class="install-card-head">
        <Icon name="install_mobile" />
        <h2 class="title-medium bold">{webStrings.install_title}</h2>
        <IconButton icon="close" label={strings.action_close} onClick={onDismiss} />
      </div>
      <p class="body-medium">{webStrings.install_text}</p>
      <div class="install-card-actions">
        <button class="button filled" type="button" onClick={onInstall}>
          {webStrings.install_action}
        </button>
      </div>
    </section>
  );
}
