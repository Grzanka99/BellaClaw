/** @jsxImportSource hono/jsx/dom */
import { useLayoutEffect } from "hono/jsx/dom";
import type { TAppContainer } from "../AppContainer";
import { EThemeMode } from "../model/Settings";
import { strings } from "../strings";
import { useStateValue } from "./components/useStateValue";
import { BellaClawNavHost } from "./navigation/BellaClawNavHost";
import { SignInNavHost } from "./navigation/SignInNavHost";
import { UpdateSnackbar } from "./UpdateSnackbar";

const DARK_SCHEME = "(prefers-color-scheme: dark)";

// The browser's bars take the theme's background, which can differ from the device's theme
function paintThemeColor() {
  const color = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
}

// The whole app: blank until the server said who is signed in, saying so while it cannot be
// reached, then the graph of that. Each graph starts fresh, so signing in or out leaves no back
// stack behind
export function App({ container }: { container: TAppContainer }) {
  const ui = useStateValue(container.app.uiState);
  const mode = ui.theme.mode;

  useLayoutEffect(() => {
    if (mode === EThemeMode.System) {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = mode;
    }

    paintThemeColor();
    const scheme = matchMedia(DARK_SCHEME);
    scheme.addEventListener("change", paintThemeColor);

    return () => {
      scheme.removeEventListener("change", paintThemeColor);
    };
  }, [mode]);

  let graph = null;

  if (ui.isSessionKnown && ui.isSignedIn) {
    graph = (
      <BellaClawNavHost
        container={container}
        hasPendingLink={ui.hasPendingLink}
        chatToOpen={ui.chatToOpen}
      />
    );
  } else if (ui.isSessionKnown) {
    graph = <SignInNavHost container={container} hasPendingLink={ui.hasPendingLink} />;
  }

  return (
    <>
      {graph}
      {!ui.isSessionKnown && ui.isServerUnreachable && (
        <output class="snackbar">
          <span class="body-medium">{strings.error_network}</span>
        </output>
      )}
      <UpdateSnackbar update={container.update} />
    </>
  );
}
