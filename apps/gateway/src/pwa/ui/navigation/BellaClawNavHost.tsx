/** @jsxImportSource hono/jsx/dom */
import { useState } from "hono/jsx/dom";
import type { TAppContainer } from "../../AppContainer";
import { HomeScreen } from "../home/HomeScreen";
import { HomeState } from "../home/HomeState";
import { SettingsScreen } from "../settings/SettingsScreen";
import { SettingsState } from "../settings/SettingsState";
import { ThemeSettingsScreen } from "../settings/theme/ThemeSettingsScreen";
import { ThemeSettingsState } from "../settings/theme/ThemeSettingsState";
import { LinkScreen } from "../signin/LinkScreen";
import { LinkState } from "../signin/LinkState";
import { NavHost } from "./NavHost";
import { Navigator, newEntryId } from "./Navigator";
import { usePendingLink } from "./PendingLinkEffect";

type TBellaClawEntry =
  | { id: number; name: "home"; state: HomeState }
  | { id: number; name: "settings"; state: SettingsState }
  | { id: number; name: "theme"; state: ThemeSettingsState }
  | { id: number; name: "link"; state: LinkState };

// The app's graph while signed in, starting at Home
export function BellaClawNavHost({
  container,
  hasPendingLink,
}: {
  container: TAppContainer;
  hasPendingLink: boolean;
}) {
  const { accounts, settings, chats, install } = container;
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
              onOpenSettings={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "settings",
                  state: new SettingsState(settings, accounts),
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
            />
          );
        }

        if (entry.name === "theme") {
          return <ThemeSettingsScreen state={entry.state} onBack={() => navigator.back(entry)} />;
        }

        return <LinkScreen state={entry.state} onClose={() => navigator.close(entry)} />;
      }}
    />
  );
}
