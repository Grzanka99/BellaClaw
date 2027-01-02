// Wording only the web app has: the install card, the Add to Home Screen sheet, the notifications ask, the Settings row's notification states and why turning them on failed, the notification of an unreadable push, the new-version snackbar, the !app page's offer of the Android app (on iPhone, of the Home Screen app's login code), the refusal of a login code of another server, and the memory reader's state with no memory open.
import { language } from "./strings";

const en = {
  install_title: "Install BellaClaw",
  install_text: "Opens in its own window, starts faster and can show notifications.",
  install_action: "Install",
  home_screen_title: "Add to Home Screen",
  home_screen_text: "On iPhone, notifications work only once BellaClaw is on the Home Screen.",
  home_screen_step_share_before: "Tap",
  home_screen_step_share_after: "Share in Safari's toolbar",
  home_screen_step_add_before: "Choose",
  home_screen_step_add: "Add to Home Screen",
  home_screen_step_open: "Open BellaClaw from the Home Screen",
  notification_ask_title: "Get replies and reminders",
  notification_ask_text: "Notifications arrive even when BellaClaw is closed.",
  notification_ask_turn_on: "Turn on",
  notifications_on: "On",
  notifications_off: "Off",
  notifications_blocked: "Blocked in the browser's site settings",
  notifications_home_screen: "Add BellaClaw to the Home Screen first",
  notifications_unavailable: "Not available here",
  notifications_failed: (step: string, reason: string) =>
    `Notifications could not be turned on while ${step}: ${reason}`,
  notifications_step_service_worker: "finding the service worker",
  notifications_step_subscribe: "subscribing",
  notifications_step_register: "registering with the server",
  notifications_no_worker: "none is registered",
  notifications_worker_inactive: "it is not active yet",
  notifications_no_keys: "the browser gave no keys",
  notifications_no_answer: "the browser did not answer",
  notification_unreadable: "New message",
  action_not_now: "Not now",
  action_got_it: "Got it",
  update_ready: "A new version is ready.",
  action_reload: "Reload",
  app_link_title: "BellaClaw app",
  app_link_text: "Sign in to the app with this chat. The link works once, for 10 minutes.",
  app_link_open: "Open in app",
  app_link_code_text: "Or copy this code and paste it on the app's sign-in screen.",
  home_screen_link_title: "BellaClaw on the Home Screen",
  home_screen_link_text:
    "To sign in BellaClaw on your Home Screen with this chat, copy this code and paste it on its sign-in screen. The code works once, for 10 minutes.",
  app_link_code: "Code",
  app_link_copy: "Copy code",
  app_link_copied: "Copied",
  error_link_other_server: "This link is for another server.",
  memories_none: "No memory open",
};

const pl: typeof en = {
  install_title: "Zainstaluj BellaClaw",
  install_text:
    "Otwiera się we własnym oknie, uruchamia się szybciej i może pokazywać powiadomienia.",
  install_action: "Zainstaluj",
  home_screen_title: "Dodaj do ekranu początkowego",
  home_screen_text:
    "Na iPhonie powiadomienia działają dopiero, gdy BellaClaw jest na ekranie początkowym.",
  home_screen_step_share_before: "Dotknij",
  home_screen_step_share_after: "Udostępnij na pasku narzędzi Safari",
  home_screen_step_add_before: "Wybierz",
  home_screen_step_add: "Do ekranu początkowego",
  home_screen_step_open: "Otwórz BellaClaw z ekranu początkowego",
  notification_ask_title: "Odbieraj odpowiedzi i przypomnienia",
  notification_ask_text:
    "Powiadomienia przychodzą nawet wtedy, gdy aplikacja BellaClaw jest zamknięta.",
  notification_ask_turn_on: "Włącz",
  notifications_on: "Włączone",
  notifications_off: "Wyłączone",
  notifications_blocked: "Zablokowane w ustawieniach witryny w przeglądarce",
  notifications_home_screen: "Najpierw dodaj BellaClaw do ekranu początkowego",
  notifications_unavailable: "Niedostępne tutaj",
  notifications_failed: (step: string, reason: string) =>
    `Nie udało się włączyć powiadomień na etapie „${step}”: ${reason}`,
  notifications_step_service_worker: "szukanie service workera",
  notifications_step_subscribe: "subskrypcja",
  notifications_step_register: "rejestracja na serwerze",
  notifications_no_worker: "żaden nie jest zarejestrowany",
  notifications_worker_inactive: "nie jest jeszcze aktywny",
  notifications_no_keys: "przeglądarka nie podała kluczy",
  notifications_no_answer: "przeglądarka nie odpowiedziała",
  notification_unreadable: "Nowa wiadomość",
  action_not_now: "Nie teraz",
  action_got_it: "Rozumiem",
  update_ready: "Dostępna jest nowa wersja.",
  action_reload: "Odśwież",
  app_link_title: "Aplikacja BellaClaw",
  app_link_text: "Zaloguj się w aplikacji za pomocą tego czatu. Link działa raz, przez 10 minut.",
  app_link_open: "Otwórz w aplikacji",
  app_link_code_text: "Albo skopiuj ten kod i wklej go na ekranie logowania aplikacji.",
  home_screen_link_title: "BellaClaw na ekranie początkowym",
  home_screen_link_text:
    "Aby zalogować się tym czatem w BellaClaw na ekranie początkowym, skopiuj ten kod i wklej go na ekranie logowania aplikacji. Kod działa raz, przez 10 minut.",
  app_link_code: "Kod",
  app_link_copy: "Kopiuj kod",
  app_link_copied: "Skopiowano",
  error_link_other_server: "Ten link prowadzi do innego serwera.",
  memories_none: "Żadne wspomnienie nie jest otwarte",
};

let selected = en;

if (language === "pl") {
  selected = pl;
}

export const webStrings = selected;
