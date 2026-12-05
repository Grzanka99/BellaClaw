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
    expect(ui.roles.map((it) => it.role)).toEqual(Object.values(EModelRole));
    expect(row(ui, EModelRole.Utility)).toEqual({
      role: EModelRole.Utility,
      model: "GLM 5",
      effort: EEffort.Low,
      serviceTier: EServiceTier.Default,
    });
    expect(row(ui, EModelRole.Main)).toEqual({
      role: EModelRole.Main,
      model: "Kimi K3.1 Pro",
      effort: undefined,
      serviceTier: EServiceTier.Default,
    });
    expect(lastRequest(pwa.requests, "/api/model")?.headers.get("X-BellaClaw-Client")).toBe("pwa");
  });

  test("a role change shows the server's answer once it is verified", async () => {
    const { pwa, settings, state } = await loadedModels();
    // the server keeps the model's default effort, not the high one asked for
    pwa.models.update = { data: modelAnswer("glm-5") };

    state.openRole(EModelRole.Main);
    expect(state.uiState.value.editor?.efforts).toEqual([
      undefined,
      EEffort.Low,
      EEffort.Medium,
      EEffort.High,
    ]);
    state.onEditorEffort(EEffort.Medium);
    state.onEditorModel("glm-5");
    // GLM 5 has no medium effort: the model's default instead
    expect(state.uiState.value.editor?.effort).toBeUndefined();
    state.onEditorEffort(EEffort.High);
    state.saveRole();

    const changing = state.uiState.value;
    expect(changing.isChanging).toBe(true);
    expect(changing.editor).toBeUndefined();
    expect(row(changing, EModelRole.Main)?.model).toBe("Kimi K3.1 Pro");
    await changed(settings);
    const ui = state.uiState.value;
    expect(row(ui, EModelRole.Main)).toEqual({
      role: EModelRole.Main,
      model: "GLM 5",
      effort: undefined,
      serviceTier: EServiceTier.Default,
    });
    expect(ui.changeError).toBeUndefined();
    expect(pwa.models.updates).toEqual([
      { aiModelPurpose: "Main", aiModel: "glm-5", aiReasoningEffort: "high" },
    ]);
  });

  test("the service tier is offered only for a model that supports one", async () => {
    const { pwa, settings, state } = await loadedModels();
    pwa.models.update = { data: modelAnswer("glm-5") };

    state.openRole(EModelRole.Main);
    expect(state.uiState.value.editor?.showsServiceTier).toBe(true);
    state.onEditorServiceTier(EServiceTier.Flex);
    state.onEditorModel("glm-5");
    expect(state.uiState.value.editor?.showsServiceTier).toBe(false);
    state.saveRole();
    await changed(settings);

    // GLM 5 takes no tier: none is sent
    expect(pwa.models.updates).toEqual([{ aiModelPurpose: "Main", aiModel: "glm-5" }]);
  });

  test("a changed service tier is sent and shown once verified", async () => {
    const { pwa, settings, state } = await loadedModels();
    pwa.models.update = { data: modelAnswer("kimi-k3.1-pro", "flex") };

    state.openRole(EModelRole.Main);
    expect(state.uiState.value.editor?.serviceTier).toBe(EServiceTier.Default);
    state.onEditorServiceTier(EServiceTier.Flex);
    expect(state.uiState.value.editor?.serviceTier).toBe(EServiceTier.Flex);
    state.saveRole();
    await changed(settings);

    expect(row(state.uiState.value, EModelRole.Main)).toEqual({
      role: EModelRole.Main,
      model: "Kimi K3.1 Pro",
      effort: undefined,
      serviceTier: EServiceTier.Flex,
    });
    expect(pwa.models.updates).toEqual([{ aiModelPurpose: "Main", aiServiceTier: "flex" }]);
  });

  test("saving an unchanged role sends nothing", async () => {
    const { pwa, settings, state } = await loadedModels();

    state.openRole(EModelRole.Main);
    expect(state.uiState.value.editor).toBeDefined();
    state.saveRole();

    expect(state.uiState.value.editor).toBeUndefined();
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
      (it) => !it.isLoading && row(it, EModelRole.Main)?.model === "GLM 5",
    );
    expect(ui.changeError).toEqual({
      kind: "server",
      status: 400,
      message: "Provider openai-codex is not connected",
    });
  });

  test("the role sheet closes when a reload no longer has its model", async () => {
    const { pwa, state } = await loadedModels();
    state.openRole(EModelRole.Main);
    expect(state.uiState.value.editor).toBeDefined();
    // the provider was changed on another device: its catalog has no Kimi
    pwa.models.model = {
      data: {
        provider: "openai-codex",
        providers: ["opencode-go", "openai-codex"],
        purposes: Object.values(EModelRole).map((purpose) => ({
          purpose,
          model: "gpt-6",
          effort: "high",
          serviceTier: "default",
        })),
        availableModels: [
          {
            id: "gpt-6",
            name: "GPT 6",
            supportedEfforts: ["low", "high"],
            supportsServiceTier: false,
          },
        ],
      },
    };

    state.retry();

    const ui = await waitFor(
      state.uiState,
      (it) => it.providerId === "openai-codex" && it.editor === undefined,
    );
    expect(row(ui, EModelRole.Main)).toEqual({
      role: EModelRole.Main,
      model: "GPT 6",
      effort: EEffort.High,
      serviceTier: EServiceTier.Default,
    });
  });

  test("a role whose model the catalog no longer has opens with the saved choice", async () => {
    const pwa = createPwaTest();
    pwa.models.model = { data: modelAnswer("kimi-k2") };
    const app = await pwa.startSignedIn();
    const state = new ModelsState(app.settings);
    await waitFor(state.uiState, (it) => !it.isLoading);

    state.openRole(EModelRole.Main);

    const editor = state.uiState.value.editor;
    expect(editor?.model).toBe("kimi-k2");
    expect(editor?.efforts).toEqual([undefined]);
    state.onEditorModel("glm-5");
    expect(state.uiState.value.editor?.model).toBe("glm-5");
  });

  test("a reload with the same models keeps the role sheet open", async () => {
    const { state } = await loadedModels();
    state.openRole(EModelRole.Main);
    state.onEditorEffort(EEffort.High);

    state.retry();
    // the gateway's answer reaches the settings within a few milliseconds
    await Bun.sleep(50);

    expect(state.uiState.value.editor?.effort).toBe(EEffort.High);
  });

  test("a failed reload closes the role sheet, and the reload after it does not reopen it", async () => {
    const { pwa, state } = await loadedModels();
    state.openRole(EModelRole.Main);
    state.onEditorEffort(EEffort.High);
    pwa.models.model = { error: "The assistant is unreachable", status: 502 };

    state.retry();
    const failed = await waitFor(state.uiState, (it) => it.loadError !== undefined);
    expect(failed.editor).toBeUndefined();

    pwa.models.model = { data: modelAnswer() };
    state.retry();

    const ui = await waitFor(state.uiState, (it) => !it.isLoading && it.loadError === undefined);
    expect(ui.editor).toBeUndefined();
  });

  test("reset asks the server for the role's default", async () => {
    const { pwa, settings, state } = await loadedModels();

    state.openRole(EModelRole.Utility);
    state.resetRole();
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
