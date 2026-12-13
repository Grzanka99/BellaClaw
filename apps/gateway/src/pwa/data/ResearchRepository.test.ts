import { afterEach, describe, expect, test } from "bun:test";
import { EResearchState, researchRunsTable, type TResearchStep } from "@bellaclaw/database";
import type { TOption } from "@bellaclaw/shared";
import { createAssistantDatabase, registerApp } from "../../test-utils";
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
  await waitFor(app.chats.bellaKey, (key) => key === bella);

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

  return { pwa, app, bella, run };
}

describe("ResearchRepositoryTest", () => {
  test("a refresh reads the latest run", async () => {
    const { app, run } = await signedIn();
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

    app.research.refresh();
    const research = await waitFor(app.research.research, (it) => it.run !== undefined);

    expect(research.run?.id).toBe("r1");
    expect(research.run?.state).toBe(ERunState.Running);
    expect(research.run?.steps.map((step) => [step.state, step.detail])).toEqual([
      [EResearchStepState.Started, "AI Act fines"],
    ]);
  });

  test("a dismissed run stays dismissed in the browser", async () => {
    const { pwa, app, run } = await signedIn();
    await run("r1", EResearchState.Completed, { endedAt: 401_000 });
    app.research.refresh();
    expect((await waitFor(app.research.research, (it) => it.run !== undefined)).isDismissed).toBe(
      false,
    );

    app.research.dismiss("r1");
    await waitFor(app.research.research, (it) => it.isDismissed);

    const reloaded = pwa.start();
    await reloaded.accounts.restore();
    reloaded.chats.refreshList();
    expect(
      (await waitFor(reloaded.research.research, (it) => it.run !== undefined)).isDismissed,
    ).toBe(true);

    await run("r2", EResearchState.Completed, { createdAt: 2_000, endedAt: 402_000 });
    reloaded.research.refresh();
    expect(
      (await waitFor(reloaded.research.research, (it) => it.run?.id === "r2")).isDismissed,
    ).toBe(false);
  });

  test("cancelling lasts until the run ends", async () => {
    const { pwa, app, bella, run } = await signedIn();
    const cancelPath = `/api/conversations/${bella}/research/cancel`;
    await run("r1", EResearchState.Running);
    pwa.gateway.assistant.researching.set(bella, "r1");
    app.research.refresh();
    await waitFor(app.research.research, (it) => it.run !== undefined);

    app.research.cancel();
    await waitFor(app.research.research, (it) => it.isCancelling);
    await waitFor(app.research.research, () =>
      pwa.requests.some((request) => request.path === cancelPath),
    );
    expect(lastRequest(pwa.requests, cancelPath)?.body).toEqual({});
    expect(app.research.research.value.isCancelling).toBe(true);

    await run("r1", EResearchState.Cancelled, { endedAt: 11_000 });
    app.research.refresh();
    const ended = await waitFor(
      app.research.research,
      (it) => it.run?.state === ERunState.Cancelled,
    );

    expect(ended.isCancelling).toBe(false);
  });

  test("a refused cancel reads the run again", async () => {
    const { app, run } = await signedIn();
    await run("r1", EResearchState.Running);
    app.research.refresh();
    await waitFor(app.research.research, (it) => it.run !== undefined);

    await run("r1", EResearchState.Completed, { endedAt: 401_000 });
    app.research.cancel();

    const research = await waitFor(
      app.research.research,
      (it) => it.run?.state === ERunState.Completed,
    );

    expect(research.isCancelling).toBe(false);
  });
});
