/** @jsxImportSource hono/jsx/dom */
// biome-ignore assist/source/organizeImports: settings/ must be resolved before its subfolders. Bun.build (1.3.14, under bun test) caches a folder without its files when it first resolves a path through it, and then cannot find SettingsScreen
import { SettingsScreen } from "../settings/SettingsScreen";
import { SettingsState } from "../settings/SettingsState";
import { BotSettingsScreen } from "../settings/BotSettingsScreen";
import { BotSettingsState } from "../settings/BotSettingsState";
import type { TOption } from "@bellaclaw/shared";
import { useEffect, useState } from "hono/jsx/dom";
import type { TAppContainer } from "../../AppContainer";
import { HomeState } from "../home/HomeState";
import { MemoriesScreen } from "../settings/memories/MemoriesScreen";
import { MemoriesState } from "../settings/memories/MemoriesState";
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
import { DrawerHost } from "./DrawerHost";
import { NavHost } from "./NavHost";
import { Navigator, newEntryId } from "./Navigator";
import { usePendingLink } from "./PendingLinkEffect";

type TBellaClawEntry =
  | { id: number; name: "home"; state: HomeState }
  | { id: number; name: "settings"; state: SettingsState }
  | { id: number; name: "theme"; state: ThemeSettingsState }
  | { id: number; name: "link"; state: LinkState }
  | { id: number; name: "models"; state: ModelsState }
  | { id: number; name: "personality"; state: PersonalityState }
  | { id: number; name: "memories"; state: MemoriesState }
  | { id: number; name: "lists"; state: ListsState }
  | { id: number; name: "botSettings"; state: BotSettingsState };

// The app's graph while signed in. Its start is the main screen: the chat with the drawer
// underneath. chatToOpen, from a tapped notification or the app's onOpenChat, pops whatever is
// above the main screen, which puts that chat in front
export function BellaClawNavHost({
  container,
  hasPendingLink,
  chatToOpen,
}: {
  container: TAppContainer;
  hasPendingLink: boolean;
  chatToOpen: TOption<string>;
}) {
  const { accounts, settings, chats, lists, push, server, facts } = container;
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

  useEffect(() => {
    const above = navigator.stack.value[1];

    if (chatToOpen !== undefined && above !== undefined) {
      navigator.close(above);
    }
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
            <DrawerHost
              container={container}
              home={entry.state}
              isOnTop={isOnTop}
              chatToOpen={chatToOpen}
              onOpenSettings={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "settings",
                  state: new SettingsState(settings, accounts, push, server),
                })
              }
              onOpenList={(listId) =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "lists",
                  state: new ListsState({ lists, listId }),
                })
              }
              onNewBot={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "botSettings",
                  state: new BotSettingsState({ chats, settings, chatId: undefined }),
                })
              }
              onOpenBotSettings={(chatId) =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "botSettings",
                  state: new BotSettingsState({ chats, settings, chatId }),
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
              onOpenMemories={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "memories",
                  state: new MemoriesState(facts),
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

        if (entry.name === "memories") {
          return <MemoriesScreen state={entry.state} onBack={() => navigator.back(entry)} />;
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

        if (entry.name === "botSettings") {
          return (
            <BotSettingsScreen
              state={entry.state}
              onBack={() => navigator.back(entry)}
              onOpenChat={(chatId) => container.app.onOpenChat(chatId)}
            />
          );
        }

        return <LinkScreen state={entry.state} onClose={() => navigator.close(entry)} />;
      }}
    />
  );
}
