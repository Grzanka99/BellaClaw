import type { TOption } from "@bellaclaw/shared";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";

const GONE = 410;

function mediaPath(key: string): string {
  return `/api/conversations/${key}/media`;
}

// ChatRepository's images: downloads history's images and keeps them in memory for the current
// session, by conversation key and media id; a session started or ended keeps none. An image the
// server no longer keeps (410) is not asked for again in the session
export class ChatImages {
  readonly #api: ApiClient;
  readonly #sessionStore: SessionStore;
  readonly #cache = new Map<string, Blob>();
  readonly #gone = new Set<string>();

  constructor(api: ApiClient, sessionStore: SessionStore) {
    this.#api = api;
    this.#sessionStore = sessionStore;
  }

  // a session started or ended: only its images stay, so none
  onSession() {
    this.#gone.clear();
    this.#cache.clear();
  }

  // the image mediaId of key, kept or downloaded; undefined when gone, signed out or not
  // reachable now
  async blob(key: string, mediaId: string): Promise<TOption<Blob>> {
    const session = this.#sessionStore.session.value;
    const id = `${key}\n${mediaId}`;
    const kept = this.#cache.get(id);

    if (session === undefined || kept !== undefined || this.#gone.has(mediaId)) {
      return kept;
    }

    const result = await this.#api.getBytesSignedIn(`${mediaPath(key)}/${mediaId}`);

    if (result.kind === "success") {
      if (this.#sessionStore.session.value !== session) {
        return undefined;
      }

      this.#cache.set(id, result.value);

      return result.value;
    }

    if (result.kind === "apiError" && result.status === GONE) {
      this.#gone.add(mediaId);
    }

    return undefined;
  }
}
