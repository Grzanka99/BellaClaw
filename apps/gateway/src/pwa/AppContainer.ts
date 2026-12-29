import { isIPhone } from "./Device";
import { AccountRepository } from "./data/AccountRepository";
import { ChatRepository } from "./data/ChatRepository";
import { FactsRepository } from "./data/FactsRepository";
import { ListsRepository, minuteTicks } from "./data/ListsRepository";
import { ChatStore } from "./data/local/ChatStore";
import { InstallStore } from "./data/local/InstallStore";
import { SessionStore } from "./data/local/SessionStore";
import { clearSiteData } from "./data/local/SiteData";
import { ThemeStore } from "./data/local/ThemeStore";
import { SOpenChatMessage } from "./data/push/PushNotifications";
import { PushRepository } from "./data/push/PushRepository";
import { BrowserPushSubscriptions } from "./data/push/PushSubscriptions";
import { RemindersRepository } from "./data/RemindersRepository";
import { ResearchRepository } from "./data/ResearchRepository";
import { ApiClient } from "./data/remote/ApiClient";
import { ServerRepository } from "./data/ServerRepository";
import { SettingsRepository } from "./data/SettingsRepository";
import { MutableState } from "./data/State";
import { AppState } from "./ui/AppState";
import { AppUpdate } from "./ui/AppUpdate";
import { NotificationAskState } from "./ui/chat/NotificationAskState";
import { InstallState } from "./ui/home/InstallState";

// Safari on iPhone outside the Home Screen: the browsers of other makers on iPhone say so in their
// user agent
function isHomeScreenMissing(): boolean {
  const agent = navigator.userAgent;

  return (
    isIPhone() &&
    /Safari\//.test(agent) &&
    !/CriOS|FxiOS|EdgiOS/.test(agent) &&
    navigator.standalone !== true
  );
}

// The app's objects, made once for the page's life
export function createAppContainer() {
  const sessionStore = new SessionStore();
  const api = new ApiClient(sessionStore);
  const subscriptions = new BrowserPushSubscriptions();
  const accounts = new AccountRepository({
    api,
    sessionStore,
    origin: location.origin,
    // a session that ends also unsubscribes and clears its notifications, where the browser has
    // push; the server already unregistered its device. A failed cleanup never keeps the site data
    // and the page
    clearSiteData: async (shouldReload) => {
      if (subscriptions.permission() !== undefined) {
        try {
          await subscriptions.unsubscribe();
          await subscriptions.closeNotifications();
        } catch {
          // the next session's subscription replaces it
        }
      }

      await clearSiteData(shouldReload);
    },
  });
  const settings = new SettingsRepository(api, sessionStore, new ThemeStore(localStorage));
  // the live stream is open while the page shows
  const foreground = new MutableState(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", () => {
    foreground.value = document.visibilityState === "visible";
  });
  const lists = new ListsRepository(api, sessionStore, minuteTicks());
  const server = new ServerRepository(api, sessionStore);
  const reminders = new RemindersRepository(api, sessionStore);
  const facts = new FactsRepository(api);
  const chats = new ChatRepository({
    api,
    sessionStore,
    settings: settings.settings,
    foreground,
    onListsChanged: () => lists.refresh(),
    onResearchChanged: (key) => research.refresh(key),
    onResearchChatChanged: (key) => research.refreshMissingAnswer(key),
    onServerChanged: () => server.refresh(),
    onRemindersChanged: () => reminders.refresh(),
  });
  const research = new ResearchRepository(
    api,
    sessionStore,
    new ChatStore(localStorage),
    chats.researchKeys,
  );

  const app = new AppState(settings, accounts);
  // a tapped notification asks this open page to show its chat
  navigator.serviceWorker?.addEventListener("message", (event) => {
    const message = SOpenChatMessage.safeParse(event.data);

    if (message.success) {
      app.onOpenChat(message.data.openChat);
    }
  });
  const installStore = new InstallStore(localStorage);
  const push = new PushRepository({
    api,
    session: sessionStore.session,
    subscriptions,
    isHomeScreenMissing: isHomeScreenMissing(),
    foreground,
    openChats: chats.openChats,
  });

  return {
    accounts,
    settings,
    chats,
    lists,
    research,
    reminders,
    facts,
    server,
    push,
    notificationAsk: new NotificationAskState(push, installStore, chats.hasNewReply),
    install: new InstallState(installStore, isHomeScreenMissing()),
    app,
    update: new AppUpdate(),
  };
}

export type TAppContainer = ReturnType<typeof createAppContainer>;
