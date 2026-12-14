import type { TOption } from "@bellaclaw/shared";
import { BELLACLAW_CHAT_ID, isNewChatId } from "../model/Chat";
import { ESendState, type TPickedImage } from "../model/Message";
import type { TModelChoice } from "../model/Models";
import type { ChatImages } from "./ChatImages";
import {
  AGENT,
  conversationOf,
  keyOf,
  type TChatState,
  type TPendingSend,
  withEntry,
  withoutEntry,
} from "./ChatState";
import { type ChatSync, Lock, messagesPath } from "./ChatSync";
import type { ApiClient } from "./remote/ApiClient";
import type { TApiResult } from "./remote/ApiResult";
import { SSentBody, type TSendBody } from "./remote/ChatBodies";
import { toModelBody } from "./SettingsMapping";
import type { MutableState } from "./State";

// the refusals whose text a failed send shows: 400, and an upload's 413 or 415
const SHOWN_REFUSALS = new Set([400, 413, 415]);

export type TChatSendsOptions = {
  api: ApiClient;
  state: MutableState<TChatState>;
  sync: ChatSync;
  images: ChatImages;
  // a plain chat's model by conversation key
  modelOf: (key: string) => TOption<TModelChoice>;
  // keeps model as the chat's pick
  setModel: (key: string, model: TModelChoice) => void;
  // forgets the pick of a new chat once it is created
  forget: (key: string) => void;
};

// ChatRepository's sends: shows each at once as pending in state, creates a new chat with sync
// first, uploads its images with images and posts it. A send outlives the screen that made it
export class ChatSends {
  readonly #api: ApiClient;
  readonly #state: MutableState<TChatState>;
  readonly #sync: ChatSync;
  readonly #images: ChatImages;
  readonly #modelOf: (key: string) => TOption<TModelChoice>;
  readonly #setModel: (key: string, model: TModelChoice) => void;
  readonly #forget: (key: string) => void;
  // one per conversation, shared by a new chat and its created key: its sends go out one at a
  // time, in the order they were sent
  readonly #locks = new Map<string, Lock>();

  constructor(options: TChatSendsOptions) {
    this.#api = options.api;
    this.#state = options.state;
    this.#sync = options.sync;
    this.#images = options.images;
    this.#modelOf = options.modelOf;
    this.#setModel = options.setModel;
    this.#forget = options.forget;
  }

  // Shows text and images at once as pending and sends them with a fresh client message id, the
  // images uploaded first, one after another in pick order; a plain chat's send, unlike BellaClaw's
  // or a bot's, names its model, which stays the chat's pick and becomes the model used last. Accepted, it shows as sent until
  // history's row with that id replaces it. False, and nothing sent, while the chat's conversation
  // is not known, or a plain chat has no model
  send(chatId: string, text: string, images: TPickedImage[]): boolean {
    const current = this.#state.value;
    const generation = current.generation;
    const key = keyOf(current, chatId);

    if (key === undefined) {
      return false;
    }

    let model: TOption<TModelChoice>;

    if (chatId !== BELLACLAW_CHAT_ID && conversationOf(current, key)?.kind !== AGENT) {
      model = this.#modelOf(key);

      if (model === undefined) {
        return false;
      }
    }

    const message: TPendingSend = {
      clientMessageId: crypto.randomUUID(),
      text,
      model,
      sentAt: Date.now(),
      images,
      uploaded: [],
      state: ESendState.Pending,
      failure: undefined,
    };
    this.#state.update((state) => {
      // a new chat created meanwhile holds its sends under its key
      const queueKey = state.createdChats.get(key) ?? key;

      return {
        ...state,
        pending: withEntry(state.pending, queueKey, [
          ...(state.pending.get(queueKey) ?? []),
          message,
        ]),
      };
    });

    // a new chat's model is kept once the chat is created, under its conversation key
    if (model !== undefined && !isNewChatId(key)) {
      this.#setModel(key, model);
    }

    void this.#post(generation, key, message);

    return true;
  }

  // sends the failed message messageId again, with the same client message id; an uploaded image
  // is not uploaded again
  retry(chatId: string, messageId: string) {
    const current = this.#state.value;
    const key = keyOf(current, chatId);

    if (key === undefined) {
      return;
    }

    const message = current.pending
      .get(key)
      ?.find((send) => send.clientMessageId === messageId && send.state === ESendState.Failed);

    if (message === undefined) {
      return;
    }

    this.#changePending(key, messageId, (send) => ({
      ...send,
      state: ESendState.Pending,
      failure: undefined,
    }));
    void this.#post(current.generation, key, message);
  }

  // Creates the chat if sendKey is a new chat's id, uploads message's images not uploaded yet,
  // then posts it; no request starts once the session of generation has ended. A conversation's
  // sends wait for the one before, so a text sent after a photo arrives after it
  #post(generation: number, sendKey: string, message: TPendingSend): Promise<void> {
    let lock = this.#locks.get(sendKey);

    if (lock === undefined) {
      lock = new Lock();
      this.#locks.set(sendKey, lock);
    }

    return lock.run(async () => {
      if (this.#state.value.generation !== generation) {
        return;
      }

      const id = message.clientMessageId;
      let key: TOption<string> = sendKey;

      if (isNewChatId(sendKey)) {
        key =
          this.#state.value.createdChats.get(sendKey) ??
          (await this.#createChat(generation, sendKey, lock, message.model));
      }

      if (key === undefined) {
        this.#markFailed(sendKey, id, undefined);
        return;
      }

      let uploaded = message.uploaded;

      for (const image of message.images.slice(uploaded.length)) {
        if (this.#state.value.generation !== generation) {
          return;
        }

        const result = await this.#images.upload(key, image);

        if (result.kind !== "success") {
          this.#markFailed(key, id, result);
          return;
        }

        const value = [...uploaded, result.value];
        uploaded = value;
        this.#changePending(key, id, (send) => ({ ...send, uploaded: value }));
      }

      if (this.#state.value.generation !== generation) {
        return;
      }

      const body: TSendBody = { clientMessageId: id, text: message.text };

      if (message.model !== undefined) {
        body.model = toModelBody(message.model);
      }

      if (uploaded.length > 0) {
        body.images = uploaded;
      }

      const result = await this.#api.postSignedIn(messagesPath(key), body, SSentBody);

      if (result.kind === "success") {
        this.#changePending(key, id, (send) => ({ ...send, state: ESendState.Stored }));
      } else {
        this.#markFailed(key, id, result);
      }
    });
  }

  // Creates the chat of newChatId, moves its sends there and keeps model, the first send's, as its
  // pick; undefined when the server could not
  async #createChat(
    generation: number,
    newChatId: string,
    lock: Lock,
    model: TOption<TModelChoice>,
  ): Promise<TOption<string>> {
    const key = await this.#sync.createChat();

    if (key === undefined || this.#state.value.generation !== generation) {
      return undefined;
    }

    // the created chat's sends keep the new chat's lock, so they stay in order across the id change
    this.#locks.set(key, lock);

    this.#state.update((current) => {
      if (current.generation !== generation) {
        return current;
      }

      const sends = [
        ...(current.pending.get(key) ?? []),
        ...(current.pending.get(newChatId) ?? []),
      ];

      return {
        ...current,
        pending: withEntry(withoutEntry(current.pending, newChatId), key, sends),
        createdChats: withEntry(current.createdChats, newChatId, key),
      };
    });

    if (model !== undefined) {
      this.#setModel(key, model);
    }

    this.#forget(newChatId);

    return key;
  }

  // marks the send failed, with the server's text for a refusal it shows
  #markFailed(key: string, clientMessageId: string, result: TOption<TApiResult<unknown>>) {
    let failure: TOption<string>;

    if (result?.kind === "apiError" && SHOWN_REFUSALS.has(result.status)) {
      failure = result.message;
    }

    this.#changePending(key, clientMessageId, (send) => ({
      ...send,
      state: ESendState.Failed,
      failure,
    }));
  }

  // changes the pending send clientMessageId if it is still there
  #changePending(
    key: string,
    clientMessageId: string,
    change: (send: TPendingSend) => TPendingSend,
  ) {
    this.#state.update((current) => {
      const sends = current.pending.get(key);

      if (sends === undefined) {
        return current;
      }

      return {
        ...current,
        pending: withEntry(
          current.pending,
          key,
          sends.map((send) => {
            if (send.clientMessageId === clientMessageId) {
              return change(send);
            }

            return send;
          }),
        ),
      };
    });
  }
}
