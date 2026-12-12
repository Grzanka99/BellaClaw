import { afterEach, describe, expect, test } from "bun:test";
import { EResearchState, researchRunsTable, type TResearchStep } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { createAssistantDatabase, registerApp } from "../../test-utils";
import { BELLACLAW_CHAT_ID } from "../model/Chat";
import { EResearchStepState, EResearchState as ERunState } from "../model/Research";
import { createPwaTest, lastRequest, PASSWORD, waitFor } from "../test-utils";

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

// The PWA signed in as ada, with the assistant's database and the conversation list read; run
// writes a research run of ada's Bella conversation about EU AI Act fines, started at createdAt
// (1 000 by default)
async function signedIn() {
  const database = await createAssistantDatabase();
  cleanups.push(database.remove);
  const pwa = createPwaTest(database.reader);
  const ada = await registerApp(pwa.gateway.sendApp, pwa.gateway.store, "ada");
  const app = pwa.start();
  await app.accounts.signIn("ada", PASSWORD);
  app.chats.refreshList();
  const accountId = ada.publicId ?? "";
  const bella = `bella:${accountId}`;
  await waitFor(app.chats.conversationKey(BELLACLAW_CHAT_ID), (key) => key === bella);

  function run(
    id: string,
    state: EResearchState,
    options: { steps?: TResearchStep[]; endedAt?: number; createdAt?: number } = {},
  ) {
    let endedAt: TOption<Date>;

    if (options.endedAt !== undefined) {
      endedAt = new Date(options.endedAt);
    }

    return database.db
      .insert(researchRunsTable)
      .values({
        id,
        ownerKey: `account:${accountId}`,
        conversationKey: bella,
        topic: "EU AI Act fines",
        task: "Find the fines issued so far.",
        state,
        steps: options.steps ?? [],
        createdAt: new Date(options.createdAt ?? 1_000),
        endedAt,
      })
      .onConflictDoUpdate({
        target: researchRunsTable.id,
        set: { state, steps: options.steps ?? [], endedAt },
      });
  }

  // the research of ada's Bella conversation
  const research = app.research.research(app.chats.conversationKey(BELLACLAW_CHAT_ID));

  return { pwa, app, bella, run, bellaResearch: research };
}

describe("ResearchRepositoryTest", () => {
  test("a refresh reads the latest run", async () => {
    const { app, bella, run, bellaResearch } = await signedIn();
    await run("r1", EResearchState.Running, {
      steps: [
        {
          stepId: "s1",
          tool: "web-search",
          label: "Web search",
          detail: "AI Act fines",
          result: undefined,
          state: "started",
          startedAt: 1_100,
          durationMs: undefined,
        },
      ],
    });

    app.research.refresh(bella);
    const research = await waitFor(bellaResearch, (it) => it.run !== undefined);

    expect(research.run?.id).toBe("r1");
    expect(research.run?.state).toBe(ERunState.Running);
    expect(research.run?.steps.map((step) => [step.state, step.detail])).toEqual([
      [EResearchStepState.Started, "AI Act fines"],
    ]);
  });

  test("a dismissed run stays dismissed in the browser", async () => {
    const { pwa, app, bella, run, bellaResearch } = await signedIn();
    await run("r1", EResearchState.Completed, { endedAt: 401_000 });
    app.research.refresh(bella);
    expect((await waitFor(bellaResearch, (it) => it.run !== undefined)).isDismissed).toBe(false);

    app.research.dismiss(bella, "r1");
    await waitFor(bellaResearch, (it) => it.isDismissed);

    const reloaded = pwa.start();
    await reloaded.accounts.restore();
    reloaded.chats.refreshList();
    const reloadedResearch = reloaded.research.research(
      reloaded.chats.conversationKey(BELLACLAW_CHAT_ID),
    );
    expect((await waitFor(reloadedResearch, (it) => it.run !== undefined)).isDismissed).toBe(true);

    await run("r2", EResearchState.Completed, { createdAt: 2_000, endedAt: 402_000 });
    reloaded.research.refresh(bella);
    expect((await waitFor(reloadedResearch, (it) => it.run?.id === "r2")).isDismissed).toBe(false);
  });

  test("cancelling lasts until the run ends", async () => {
    const { pwa, app, bella, run, bellaResearch } = await signedIn();
    const cancelPath = `/api/conversations/${bella}/research/cancel`;
    await run("r1", EResearchState.Running);
    pwa.gateway.assistant.researching.set(bella, "r1");
    app.research.refresh(bella);
    await waitFor(bellaResearch, (it) => it.run !== undefined);

    app.research.cancel(bella);
    await waitFor(bellaResearch, (it) => it.isCancelling);
    await waitFor(bellaResearch, () => pwa.requests.some((request) => request.path === cancelPath));
    expect(lastRequest(pwa.requests, cancelPath)?.body).toEqual({});
    expect(bellaResearch.value.isCancelling).toBe(true);

    await run("r1", EResearchState.Cancelled, { endedAt: 11_000 });
    app.research.refresh(bella);
    const ended = await waitFor(bellaResearch, (it) => it.run?.state === ERunState.Cancelled);

    expect(ended.isCancelling).toBe(false);
  });

  test("a refused cancel reads the run again", async () => {
    const { app, bella, run, bellaResearch } = await signedIn();
    await run("r1", EResearchState.Running);
    app.research.refresh(bella);
    await waitFor(bellaResearch, (it) => it.run !== undefined);

    await run("r1", EResearchState.Completed, { endedAt: 401_000 });
    app.research.cancel(bella);

    const research = await waitFor(bellaResearch, (it) => it.run?.state === ERunState.Completed);

    expect(research.isCancelling).toBe(false);
  });
});
