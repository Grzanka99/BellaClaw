// Browser features the PWA uses that TypeScript's DOM library does not declare yet.

// Trusted Types: the page's one policy makes the service worker's URL
interface TrustedScriptURL {
  toString(): string;
}

interface TrustedTypePolicy {
  createScriptURL(input: string): TrustedScriptURL;
}

interface TrustedTypePolicyFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL: (input: string) => string },
  ): TrustedTypePolicy;
}

interface Window {
  trustedTypes?: TrustedTypePolicyFactory;
}

interface ServiceWorkerContainer {
  register(
    scriptURL: TrustedScriptURL,
    options?: RegistrationOptions,
  ): Promise<ServiceWorkerRegistration>;
}

// Chrome's install prompt, which the page holds back to offer from its own card
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}

// Safari on iPhone: true when opened from the Home Screen
interface Navigator {
  standalone?: boolean;
}
