import type { TOption } from "@bellaclaw/shared";
import type { TAccountError } from "../model/Account";
import type { TFactCloud } from "../model/Fact";
import type { TLoadable } from "../model/Settings";
import { failureOf } from "./AccountRepository";
import type { ApiClient } from "./remote/ApiClient";
import { SFactForgottenBody, SFactsBody } from "./remote/FactBodies";

const NOT_FOUND = 404;

// The facts BellaClaw remembers about the account, read fresh on each call; nothing is held.
export class FactsRepository {
  readonly #api: ApiClient;

  constructor(api: ApiClient) {
    this.#api = api;
  }

  // the facts and their links, or why they could not be read
  async facts(): Promise<TLoadable<TFactCloud>> {
    const result = await this.#api.getSignedIn("/api/facts", SFactsBody);

    if (result.kind !== "success") {
      return { kind: "failed", error: failureOf(result) };
    }

    return {
      kind: "loaded",
      value: {
        facts: result.value.nodes.map((node) => ({
          id: node.id,
          text: node.text,
          learnedAt: node.createdAt,
          isEssential: node.essential,
          x: node.x,
          y: node.y,
          z: node.z,
        })),
        links: result.value.links,
      },
    };
  }

  // Has the assistant forget the fact id; undefined once forgotten, else why not. A 404 is a fact
  // already gone (forgotten or replaced meanwhile), so it counts as forgotten. The assistant may take
  // minutes while its memory is busy, so the request waits as long as the gateway does
  async forget(id: number): Promise<TOption<TAccountError>> {
    const result = await this.#api.deleteSignedInLongWait(`/api/facts/${id}`, SFactForgottenBody);

    if (result.kind === "success" || (result.kind === "apiError" && result.status === NOT_FOUND)) {
      return undefined;
    }

    return failureOf(result);
  }
}
