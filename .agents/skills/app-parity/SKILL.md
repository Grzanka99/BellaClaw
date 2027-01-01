---
name: app-parity
description: The Android app and the PWA are twins. Use before changing a screen, repository, model type, string or colour in apps/android or apps/gateway/src/pwa, or a route or stream event of the gateway's app API.
---

# app-parity

`apps/android/app/src/main/java/one/scary/bellaclaw` and `apps/gateway/src/pwa` are **twins**: one
design, one API (`docs/gateway.md`), the same layout (`model`, `data`, `ui/<feature>`). A change to
one lands in its twin in the same pull request.

## Steps

1. **Find the twin**: the file of the same name, other extension (`ui/chat/ListTile.kt` ↔
   `ui/chat/ListTile.tsx`); where names differ, the file with the same role in the same folder. A
   screen's `XViewModel.kt` with its `XUiState.kt` ↔ `XState.ts` (pure, tested); `XRoute.kt` with
   `XScreen.kt` ↔ `XScreen.tsx`. Done when you hold both paths.
2. **Logic, test first, in both.** Add the case to both suites under the same name: the Android
   test class name is the PWA's `describe` name. Run `./gradlew testDebugUnitTest` in
   `apps/android` and `bun test --cwd apps/gateway src/pwa`. Done when both pass.
3. **Strings and colours.** Edit only Android's `res/values/strings.xml` or `ui/theme/Color.kt`,
   then `bun run pwa:tokens`. Wording only the browser needs goes in `pwa/webStrings.ts`. Done when
   the diff holds the regenerated `strings.ts`, `ui/theme/tokens.css` or `manifest.webmanifest`.
4. **API change.** `docs/gateway.md` first, then each client's API layer: `data/remote/*Bodies.kt`
   and `ApiClient.kt` ↔ `pwa/data/remote/*Bodies.ts` and `ApiClient.ts`.
5. **Look at both at 412 px wide, light and dark**: Android on the AVD `T3_Pixel_10_API_37`, the PWA
   in headless Chromium at 412×915. Done when they differ only by a Differences row.
6. **Behaviour for one twin only**: add its Differences row, with the reason. A new `ui/` folder or
   Android test class needs its twin, or `pwa/parity.test.ts` fails; a test class that stays
   Android-only goes into that test's list, with its reason.

Finished when every changed file's twin is changed too, already behaves as intended, or the
behaviour has its row. New UI on
either twin starts from the user's design.

## Differences

Behaviour that differs between the twins. Android test classes without a twin are listed in
`pwa/parity.test.ts`.

| Android | PWA | Why |
| --- | --- | --- |
| Server address field on sign-in; a login code names its server | None; a code naming another server is refused | The server is the page's origin |
| Bearer token in `SessionStore`, no idle expiry | HttpOnly cookie, ends 90 days after the last request | Script never holds the session |
| On disk: drafts, image cache, model per chat, last model, last seen row, swiped finished lists, personality draft | Memory only; gone on reload. Nothing is unread right after a load; swiped lists come back | Nothing about chats is stored in the browser |
| Theme and the research runs whose Answer tiles were dismissed kept across sign-out; a deleted conversation's run dropped | `localStorage` holds the theme mode and four dismissed flags (install card, Add to Home Screen sheet, notification ask, the research run whose Answer tile was dismissed, by id, per chat); sign-out or a session the server ends clears it, theme back to System; a deleted conversation's run stays until then | Sign-out clears site data |
| A session that ends shows sign-in | The page reloads, unless a login link waits: then it stays on the link's signed-out step | Leaves nothing of the session in memory |
| Session read from disk at start | The network error as a snackbar while the server is unreachable and the session unknown | Only the server knows the session |
| Dictation: an empty composer shows the mic in Send's place | None: an empty composer shows Send, off | The browser's speech API sends audio to Google or Apple |
| Dynamic color | None | Reads the Android wallpaper |
| The device's monospace font | Roboto Mono, served by the gateway | No third-party fonts |
| Picked image shows a checking state | Checked at once | The browser has the file's type and size at once |
| The drawer list's fading edges blur progressively; the conversation turns into the bar's frosted glass behind the composer | Gradient only, to the opaque background behind the composer | The user's decision |
| Predictive Back shrinks the screen into what was tapped under the finger | The screen shrinks once Back happens | The browser gives a page no Back progress |
| While a screen closes, only a tap on what it shrinks into reaches Home, and opens the screen again | Every tap passes through to Home | Compose passes a touch to a sibling only from the navigation host's own content |
| A screen opened again while it closes is a new one, its content loaded afresh | The closing screen turns round as it was | Navigation cannot take a pop back |
| A released drag settles with the finger's speed | Settles on the fixed 520 ms curve | A CSS transition takes no starting speed |
| Only a touch on the moving chat page holds the layers | A touch on the drawer holds them too, and its tap or scroll still works | Compose gives a touch to one gesture, so a hold on the drawer would take its taps and scrolling |
| Drags from the system gesture zones stay with Back | Drags from 24 px at either side stay with Back | The browser does not say where its Back zones are |
| A selection's own drags never reach the drawer | While text is selected no drag moves the drawer, nor does one starting in the focused composer | The browser sends the page the selection's and the cursor's drags too |
| BellaClaw's chat stays under a plain chat and comes back as it was | BellaClaw's chat opens afresh | A chat left open underneath would read its new replies |
| A tap anywhere on an open card folds it | Only its header | The header is the card's one button |
| A fact's long text, scrolled to its top, closes the sheet on a drag down | A fact's long text only scrolls; a drag down on the rest of the sheet closes it | A scrolling element does not hand its overscroll to the page |
| Screen readers step through the memory cloud with the canvas's Next and Previous actions | A hidden slider steps through the facts | Each platform's own means; the web has no custom actions |
| FCM data message; BellaClaw and Chats channels, each switched off in Android settings | Web Push; the service worker shows it, one notification per chat (tagged) | Platform |
| Drops the push for the chat on screen | Shows every push; the page closes its open chat's notifications | A browser may revoke a subscription whose push shows nothing |
| Plain chat's notification has the chat's title and fetches the full text; a bot's has its name from the list, else the push's | Plain chat's titled "Chats", a bot's with the push's title; the payload's text | The worker shows from the payload alone |
| Asks the notification permission once, at start; Settings row opens Android's notification settings | Ask card under a chat's bar after a reply arrived; Settings row turns notifications on and off; on iPhone outside the Home Screen both open the Add to Home Screen steps | The browser prompts only on a tap |
| None | Install card, Add to Home Screen sheet, new-version snackbar | Browser-only needs |
| Version and update row in Settings | None | The browser loads the new version itself |
| None | The `!app` link page also offers "Open in app" and the code to paste; on iPhone only the code | The PWA is that page |
| Deleting the last list closes the screen at once | Waits for the answer, then closes | A refused delete shows why |
| A row just added takes actions under a placeholder id, which the server refuses | No tick, edit, delete or move until the server gave it an id | Changes name items by server id |
