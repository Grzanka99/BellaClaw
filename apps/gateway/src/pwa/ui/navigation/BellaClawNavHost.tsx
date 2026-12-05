/** @jsxImportSource hono/jsx/dom */
// biome-ignore assist/source/organizeImports: settings/ must be resolved before its subfolders. Bun.build (1.3.14, under bun test) caches a folder without its files when it first resolves a path through it, and then cannot find SettingsScreen
import { SettingsScreen } from "../settings/SettingsScreen";
import { SettingsState } from "../settings/SettingsState";
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useState } from "hono/jsx/dom";
import type { TAppContainer } from "../../AppContainer";
import { BELLACLAW_CHAT_ID, newChatId } from "../../model/Chat";
import { ChatScreen } from "../chat/ChatScreen";
import { ChatState } from "../chat/ChatState";
import { HomeScreen } from "../home/HomeScreen";
import { HomeState } from "../home/HomeState";
import { ModelsScreen } from "../settings/models/ModelsScreen";
import { ModelsState } from "../settings/models/ModelsState";
import { PersonalityScreen } from "../settings/personality/PersonalityScreen";
import { PersonalityState } from "../settings/personality/PersonalityState";
import { ThemeSettingsScreen } from "../settings/theme/ThemeSettingsScreen";
import { ThemeSettingsState } from "../settings/theme/ThemeSettingsState";
import { LinkScreen } from "../signin/LinkScreen";
import { LinkState } from "../signin/LinkState";
import { ListsScreen } from "../lists/ListsScreen";
import { ListsState } from "../lists/ListsState";
import { NavHost } from "./NavHost";
import { historyIndex, Navigator, newEntryId } from "./Navigator";
import { usePendingLink } from "./PendingLinkEffect";

type TBellaClawEntry =
  | { id: number; name: "home"; state: HomeState }
  | { id: number; name: "chat"; chatId: string; state: ChatState }
  | { id: number; name: "settings"; state: SettingsState }
  | { id: number; name: "theme"; state: ThemeSettingsState }
  | { id: number; name: "link"; state: LinkState }
  | { id: number; name: "models"; state: ModelsState }
  | { id: number; name: "personality"; state: PersonalityState }
  | { id: number; name: "lists"; state: ListsState };

// The app's graph while signed in, starting at Home. Home sits under the BellaClaw chat, so Back
// from it lands on Home. chatToOpen, from a tapped notification, replaces whatever is above Home
// unless that chat is already on top, and is then reported opened
export function BellaClawNavHost({
  container,
  hasPendingLink,
  chatToOpen,
}: {
  container: TAppContainer;
  hasPendingLink: boolean;
  chatToOpen: TOption<string>;
}) {
  const { accounts, settings, chats, lists, research, install, push, notificationAsk } = container;
  const [navigator] = useState(
    () =>
      new Navigator<TBellaClawEntry>(
        { id: newEntryId(), name: "home", state: new HomeState(chats) },
        (entry) => {
          if (entry.name === "link") {
            entry.state.dismiss();
          }
        },
      ),
  );

  const chatEntry = (chatId: string): TBellaClawEntry => ({
    id: newEntryId(),
    name: "chat",
    chatId,
    state: new ChatState({ chats, lists, research, settings, chatId }),
  });

  // the graph starts with BellaClaw's chat open, once the history is back at Home's entry
  useEffect(() => {
    if (historyIndex(history.state) === 0) {
      navigator.pushNow(chatEntry(BELLACLAW_CHAT_ID));
      return;
    }

    const onReturn = () => setTimeout(() => navigator.pushNow(chatEntry(BELLACLAW_CHAT_ID)));
    window.addEventListener("popstate", onReturn, { once: true });

    return () => {
      window.removeEventListener("popstate", onReturn);
    };
  }, []);

  useEffect(() => {
    if (chatToOpen === undefined) {
      return;
    }

    const top = navigator.stack.value.at(-1);

    if (top?.name !== "chat" || top.chatId !== chatToOpen) {
      navigator.replaceAboveStart(chatEntry(chatToOpen));
    }

    container.app.onChatOpened();
  }, [chatToOpen]);

  usePendingLink(
    navigator,
    hasPendingLink,
    (): TBellaClawEntry => ({
      id: newEntryId(),
      name: "link",
      state: new LinkState(accounts),
    }),
  );

  return (
    <NavHost
      navigator={navigator}
      render={(entry, isOnTop) => {
        if (entry.name === "home") {
          return (
            <HomeScreen
              state={entry.state}
              install={install}
              isOnTop={isOnTop}
              onOpenChat={(chatId) => navigator.push(entry, chatEntry(chatId))}
              onNewChat={() => navigator.push(entry, chatEntry(newChatId()))}
              onOpenSettings={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "settings",
                  state: new SettingsState(settings, accounts, push),
                })
              }
            />
          );
        }

        if (entry.name === "chat") {
          return (
            <ChatScreen
              state={entry.state}
              ask={notificationAsk}
              onBack={() => navigator.back(entry)}
              onChatMissing={() => navigator.close(entry)}
              onOpenList={(listId) =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "lists",
                  state: new ListsState({ lists, listId }),
                })
              }
            />
          );
        }

        if (entry.name === "settings") {
          return (
            <SettingsScreen
              state={entry.state}
              onBack={() => navigator.back(entry)}
              onOpenTheme={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "theme",
                  state: new ThemeSettingsState(settings),
                })
              }
              onOpenModels={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "models",
                  state: new ModelsState(settings),
                })
              }
              onOpenPersonality={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "personality",
                  state: new PersonalityState(settings),
                })
              }
            />
          );
        }

        if (entry.name === "theme") {
          return <ThemeSettingsScreen state={entry.state} onBack={() => navigator.back(entry)} />;
        }

        if (entry.name === "models") {
          return <ModelsScreen state={entry.state} onBack={() => navigator.back(entry)} />;
        }

        if (entry.name === "personality") {
          return <PersonalityScreen state={entry.state} onBack={() => navigator.back(entry)} />;
        }

        if (entry.name === "lists") {
          return (
            <ListsScreen
              state={entry.state}
              onBack={() => navigator.back(entry)}
              onGone={() => navigator.close(entry)}
            />
          );
        }

        return <LinkScreen state={entry.state} onClose={() => navigator.close(entry)} />;
      }}
    />
  );
}
