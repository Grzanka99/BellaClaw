import { describe, expect, test } from "bun:test";
import type { SettingsRepository } from "../../../data/SettingsRepository";
import { EEffort, EModelRole, EServiceTier } from "../../../model/Models";
import { createPwaTest, lastRequest, modelAnswer, waitFor } from "../../../test-utils";
import { ModelsState, type TModelsUiState } from "./ModelsState";

// the PWA signed in as ada, and Models opened once its models have loaded
async function loadedModels() {
  const pwa = createPwaTest();
  const app = await pwa.startSignedIn();
  const state = new ModelsState(app.settings);
  await waitFor(state.uiState, (ui) => !ui.isLoading);

  return { pwa, ...app, state };
}

function row(ui: TModelsUiState, role: EModelRole) {
  return ui.roles.find((it) => it.role === role);
}

// resolves once the change the server verifies has its answer
function changed(settings: SettingsRepository) {
  return waitFor(settings.settings, (it) => !it.isChangingModels);
}

describe("ModelsViewModelTest", () => {
  test("shows the server's provider and roles once they load", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new ModelsState(app.settings);
    expect(state.uiState.value.isLoading).toBe(true);

    const ui = await waitFor(state.uiState, (it) => !it.isLoading);

    expect(ui.providers).toEqual(["opencode-go", "openai-codex"]);
    expect(ui.providerId).toBe("opencode-go");
    expect(ui.models.map((it) => it.id)).toEqual(["kimi-k3.1-pro", "glm-5"]);
    expect(ui.roles.map((it) => it.role)).toEqual(Object.values(EModelRole));
    expect(row(ui, EModelRole.Utility)).toEqual({
      role: EModelRole.Utility,
      model: "glm-5",
      modelName: "GLM 5",
      effort: EEffort.Low,
      serviceTier: EServiceTier.Default,
      efforts: [undefined, EEffort.Low, EEffort.High],
      showsServiceTier: false,
    });
    expect(row(ui, EModelRole.Main)).toEqual({
      role: EModelRole.Main,
      model: "kimi-k3.1-pro",
      modelName: "Kimi K3.1 Pro",
      effort: undefined,
      serviceTier: EServiceTier.Default,
      efforts: [undefined, EEffort.Low, EEffort.Medium, EEffort.High],
      showsServiceTier: true,
    });
    expect(lastRequest(pwa.requests, "/api/model")?.headers.get("X-BellaClaw-Client")).toBe("pwa");
  });

  test("a tapped model is sent at once and shown once the server verified it", async () => {
    const { pwa, settings, state } = await loadedModels();
    pwa.models.update = { data: modelAnswer("glm-5") };

    state.selectModel(EModelRole.Main, "glm-5");

    const changing = state.uiState.value;
    expect(changing.isChanging).toBe(true);
    expect(row(changing, EModelRole.Main)?.modelName).toBe("Kimi K3.1 Pro");
    await changed(settings);
    const ui = state.uiState.value;
    expect(row(ui, EModelRole.Main)?.modelName).toBe("GLM 5");
    expect(row(ui, EModelRole.Main)?.efforts).toEqual([undefined, EEffort.Low, EEffort.High]);
    expect(ui.changeError).toBeUndefined();
    expect(pwa.models.updates).toEqual([{ aiModelPurpose: "Main", aiModel: "glm-5" }]);
  });

  test("a model without the role's effort takes the model's own default", async () => {
    const pwa = createPwaTest();
    // Main runs Kimi at medium, which GLM 5 lacks
    const answer = modelAnswer();
    answer.purposes = answer.purposes.map((it) => {
      if (it.purpose === "Main") {
        return { ...it, effort: "medium" };
      }

      return it;
    });
    pwa.models.model = { data: answer };
    const app = await pwa.startSignedIn();
    const state = new ModelsState(app.settings);
    await waitFor(state.uiState, (it) => row(it, EModelRole.Main)?.effort === EEffort.Medium);
    pwa.models.update = { data: modelAnswer("glm-5") };

    state.selectModel(EModelRole.Main, "glm-5");
    await changed(app.settings);

    expect(pwa.models.updates).toEqual([
      { aiModelPurpose: "Main", aiModel: "glm-5", resetAiReasoningEffort: true },
    ]);
  });

  test("a tapped effort is sent at once", async () => {
    const { pwa, settings, state } = await loadedModels();
    pwa.models.update = { data: modelAnswer() };

    state.selectEffort(EModelRole.Utility, EEffort.High);
    expect(state.uiState.value.isChanging).toBe(true);
    await changed(settings);

    expect(pwa.models.updates).toEqual([{ aiModelPurpose: "Utility", aiReasoningEffort: "high" }]);
  });

  test("a changed service tier is sent and shown once verified", async () => {
    const { pwa, settings, state } = await loadedModels();
    pwa.models.update = { data: modelAnswer("kimi-k3.1-pro", "flex") };
    expect(row(state.uiState.value, EModelRole.Utility)?.showsServiceTier).toBe(false);

    state.selectServiceTier(EModelRole.Main, EServiceTier.Flex);
    await changed(settings);

    expect(row(state.uiState.value, EModelRole.Main)?.serviceTier).toBe(EServiceTier.Flex);
    expect(pwa.models.updates).toEqual([{ aiModelPurpose: "Main", aiServiceTier: "flex" }]);
  });

  test("tapping what the role has sends nothing", async () => {
    const { pwa, settings, state } = await loadedModels();

    state.selectModel(EModelRole.Main, "kimi-k3.1-pro");
    state.selectEffort(EModelRole.Main, undefined);

    expect(settings.settings.value.isChangingModels).toBe(false);
    expect(pwa.models.updates).toEqual([]);
  });

  test("a refused change shows why and keeps the settings the server has", async () => {
    const { pwa, state } = await loadedModels();
    pwa.models.update = { error: "Provider openai-codex is not connected", status: 400 };

    state.selectProvider("openai-codex");

    const ui = await waitFor(state.uiState, (it) => it.changeError !== undefined);
    expect(ui.changeError).toEqual({
      kind: "server",
      status: 400,
      message: "Provider openai-codex is not connected",
    });
    expect(ui.providerId).toBe("opencode-go");
    expect(pwa.models.updates).toEqual([{ aiProvider: "openai-codex" }]);
  });

  test("a refusal is still shown after reopening Models", async () => {
    const { pwa, settings, state } = await loadedModels();
    pwa.models.update = { error: "Provider openai-codex is not connected", status: 400 };
    state.selectProvider("openai-codex");
    await waitFor(state.uiState, (it) => it.changeError !== undefined);

    // meanwhile Main was changed on another device; the reload shows it
    pwa.models.model = { data: modelAnswer("glm-5") };

    const reopened = new ModelsState(settings);

    const ui = await waitFor(
      reopened.uiState,
      (it) => !it.isLoading && row(it, EModelRole.Main)?.modelName === "GLM 5",
    );
    expect(ui.changeError).toEqual({
      kind: "server",
      status: 400,
      message: "Provider openai-codex is not connected",
    });
  });

  test("a role whose model the provider no longer lists shows it by its id", async () => {
    const pwa = createPwaTest();
    pwa.models.model = { data: modelAnswer("kimi-k2") };
    const app = await pwa.startSignedIn();
    const state = new ModelsState(app.settings);

    const ui = await waitFor(state.uiState, (it) => !it.isLoading);

    const main = row(ui, EModelRole.Main);
    expect(main?.modelName).toBe("kimi-k2");
    expect(main?.efforts).toEqual([undefined]);
    expect(main?.showsServiceTier).toBe(false);
  });

  test("reset asks the server for the role's default", async () => {
    const { pwa, settings, state } = await loadedModels();

    state.resetRole(EModelRole.Utility);
    await changed(settings);

    expect(pwa.models.updates).toEqual([{ aiModelPurpose: "Utility", resetAiModel: true }]);
  });

  test("a failed load shows why, and retry loads", async () => {
    const pwa = createPwaTest();
    pwa.models.model = { error: "The assistant is unreachable", status: 502 };
    const app = await pwa.startSignedIn();
    // the load when the session starts fails first; then the screen's own load
    await waitFor(app.settings.settings, (it) => it.models.kind === "failed");
    const state = new ModelsState(app.settings);

    const failed = await waitFor(state.uiState, (it) => it.loadError !== undefined);
    expect(failed.loadError).toEqual({
      kind: "server",
      status: 502,
      message: "The assistant is unreachable",
    });

    pwa.models.model = { data: modelAnswer() };
    state.retry();

    const ui = await waitFor(state.uiState, (it) => !it.isLoading && it.loadError === undefined);
    expect(ui.providerId).toBe("opencode-go");
  });
});
