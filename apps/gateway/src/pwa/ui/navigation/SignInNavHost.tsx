/** @jsxImportSource hono/jsx/dom */
import { useState } from "hono/jsx/dom";
import type { TAppContainer } from "../../AppContainer";
import { LinkScreen } from "../signin/LinkScreen";
import { LinkState } from "../signin/LinkState";
import { RegisterScreen } from "../signin/RegisterScreen";
import { RegisterState } from "../signin/RegisterState";
import { SignInScreen } from "../signin/SignInScreen";
import { SignInState } from "../signin/SignInState";
import { NavHost } from "./NavHost";
import { Navigator, newEntryId } from "./Navigator";
import { usePendingLink } from "./PendingLinkEffect";

type TSignInEntry =
  | { id: number; name: "signIn"; state: SignInState }
  | { id: number; name: "register"; state: RegisterState }
  | { id: number; name: "link"; state: LinkState };

// The whole app while signed out: sign-in, account creation and the login link confirmation
export function SignInNavHost({
  container,
  hasPendingLink,
}: {
  container: TAppContainer;
  hasPendingLink: boolean;
}) {
  const { accounts } = container;
  const [navigator] = useState(
    () =>
      new Navigator<TSignInEntry>(
        { id: newEntryId(), name: "signIn", state: new SignInState(accounts) },
        (entry) => {
          // every way out drops the link, so the next link opens the screen again
          if (entry.name === "link") {
            entry.state.dismiss();
          }
        },
      ),
  );

  usePendingLink(
    navigator,
    hasPendingLink,
    (): TSignInEntry => ({
      id: newEntryId(),
      name: "link",
      state: new LinkState(accounts),
    }),
  );

  return (
    <NavHost
      navigator={navigator}
      render={(entry) => {
        if (entry.name === "signIn") {
          return (
            <SignInScreen
              state={entry.state}
              onCreateAccount={() =>
                navigator.push(entry, {
                  id: newEntryId(),
                  name: "register",
                  state: new RegisterState(accounts),
                })
              }
            />
          );
        }

        if (entry.name === "register") {
          return <RegisterScreen state={entry.state} onBack={() => navigator.back(entry)} />;
        }

        return <LinkScreen state={entry.state} onClose={() => navigator.close(entry)} />;
      }}
    />
  );
}
