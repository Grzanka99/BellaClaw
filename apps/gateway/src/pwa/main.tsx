/** @jsxImportSource hono/jsx/dom */
import "./ZodConfig";
import { render } from "hono/jsx/dom";
import { createAppContainer } from "./AppContainer";
import { language } from "./strings";
import { App } from "./ui/App";

// the service worker's one address; the page's Trusted Types policy makes no other script URL
const SW_URL = "/sw.js";

document.documentElement.lang = language;

const container = createAppContainer();

// The !app page: its token leaves the address bar before anything else runs
if (location.pathname === "/app") {
  const token = new URLSearchParams(location.search).get("token") ?? undefined;
  history.replaceState(null, "", "/");
  container.app.onAppLink(token);
}

// A tapped notification opened the page at its chat: the chat leaves the address bar and opens
// once signed in
const chatToOpen = new URLSearchParams(location.search).get("chat");

if (location.pathname === "/" && chatToOpen !== null) {
  history.replaceState(null, "", "/");
  container.app.onOpenChat(chatToOpen);
}

// Chrome's install prompt waits for the drawer's card
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  container.install.onInstallPrompt(event);
});
window.addEventListener("appinstalled", () => container.install.onInstalled());

async function registerServiceWorker() {
  const options: RegistrationOptions = { scope: "/", updateViaCache: "none" };
  let registration: ServiceWorkerRegistration;

  if (window.trustedTypes === undefined) {
    registration = await navigator.serviceWorker.register(SW_URL, options);
  } else {
    const policy = window.trustedTypes.createPolicy("bellaclaw-sw", {
      createScriptURL: () => SW_URL,
    });
    registration = await navigator.serviceWorker.register(policy.createScriptURL(SW_URL), options);
  }

  container.update.watch(registration);
}

if ("serviceWorker" in navigator) {
  registerServiceWorker();
}

const root = document.getElementById("root");

if (root !== null) {
  render(<App container={container} />, root);
}

container.accounts.restore();
