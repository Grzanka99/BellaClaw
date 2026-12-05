import { describe, expect, test } from "bun:test";
import { createPwaTest, lastRequest, waitFor } from "../../../test-utils";
import { PersonalityState } from "./PersonalityState";

// the PWA signed in as ada, and Personality opened once it has loaded
async function loadedPersonality() {
  const pwa = createPwaTest();
  const app = await pwa.startSignedIn();
  const state = new PersonalityState(app.settings);
  await waitFor(state.uiState, (ui) => !ui.isLoading);

  return { pwa, ...app, state };
}

describe("PersonalityViewModelTest", () => {
  test("shows the server's personality with nothing to save", async () => {
    const pwa = createPwaTest();
    const app = await pwa.startSignedIn();
    const state = new PersonalityState(app.settings);

    const ui = await waitFor(state.uiState, (it) => !it.isLoading);

    expect(ui.bellaClaw).toBe("You are Bella.");
    expect(ui.useInChats).toBe(true);
    expect(ui.chats).toBe("");
    expect(ui.canSave).toBe(false);
  });

  test("saving sends the edits and shows the server's answer", async () => {
    const { pwa, settings, state } = await loadedPersonality();

    state.onUseInChatsChange(false);
    state.onChatsChange("Keep it short.");
    state.onBellaClawChange("  Be brief.  ");
    expect(state.uiState.value.canSave).toBe(true);
    await state.save();

    const saved = state.uiState.value;
    expect(saved.isSaved).toBe(true);
    expect(saved.bellaClaw).toBe("  Be brief.  ");
    expect(saved.canSave).toBe(false);
    expect(settings.settings.value.personality).toEqual({
      kind: "loaded",
      value: { bellaClaw: "  Be brief.  ", useInChats: false, chats: "Keep it short." },
    });
    expect(lastRequest(pwa.requests, "/api/personality")?.body).toEqual({
      bellaPersona: "  Be brief.  ",
      plainChatsUseBellaPersona: false,
      plainChatsPersona: "Keep it short.",
    });

    state.onSaveHandled();
    expect(state.uiState.value.isSaved).toBe(false);
  });

  test("a refused save keeps the draft and shows the server's text", async () => {
    const { pwa, state } = await loadedPersonality();
    pwa.gateway.assistant.internalApi.updatePersonality = async () => ({
      error: "bellaPersona must not be blank",
      status: 400,
    });

    state.onBellaClawChange(" ");
    await state.save();

    const ui = state.uiState.value;
    expect(ui.saveError).toEqual({
      kind: "server",
      status: 400,
      message: "bellaPersona must not be blank",
    });
    expect(ui.bellaClaw).toBe(" ");
    expect(ui.canSave).toBe(true);
    expect(ui.isSaved).toBe(false);
  });

  test("undoing an edit leaves nothing to save", async () => {
    const { state } = await loadedPersonality();

    state.onUseInChatsChange(false);
    state.onUseInChatsChange(true);

    expect(state.uiState.value.useInChats).toBe(true);
    expect(state.uiState.value.canSave).toBe(false);
  });
});
