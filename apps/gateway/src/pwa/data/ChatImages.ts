import type { TOption } from "@bellaclaw/shared";
import { EImageRefusal, type TImageCheck, type TPickedImage } from "../model/Message";
import type { SessionStore } from "./local/SessionStore";
import type { ApiClient } from "./remote/ApiClient";
import type { TApiResult } from "./remote/ApiResult";
import { SMediaBody, type TMediaBody } from "./remote/ChatBodies";

const GONE = 410;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function mediaPath(key: string): string {
  return `/api/conversations/${key}/media`;
}

// ChatRepository's images: checks a picked image against the server's limits, uploads it, and
// downloads history's images, keeping them in memory for the current session, by conversation key
// and media id; a session started or ended keeps none. An image the server no longer keeps (410) is
// not asked for again in the session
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

  // the picked file if the server takes it: JPEG, PNG, WebP or GIF, 5 MB at most
  check(file: Blob): TImageCheck {
    if (!TYPES.has(file.type)) {
      return { kind: "refused", reason: EImageRefusal.UnsupportedType };
    }

    if (file.size > MAX_BYTES) {
      return { kind: "refused", reason: EImageRefusal.TooLarge };
    }

    return { kind: "ready", image: { file, mimeType: file.type } };
  }

  // Uploads image to key. Its bytes are kept under the answer's id, so its history row needs no
  // download
  async upload(key: string, image: TPickedImage): Promise<TApiResult<TMediaBody>> {
    const session = this.#sessionStore.session.value;
    const result = await this.#api.postBytesSignedIn(mediaPath(key), image.file, SMediaBody);

    if (result.kind === "success" && this.#sessionStore.session.value === session) {
      this.#cache.set(`${key}\n${result.value.id}`, image.file);
    }

    return result;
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
