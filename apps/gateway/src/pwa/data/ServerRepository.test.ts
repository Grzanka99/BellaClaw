import { describe, expect, test } from "bun:test";
import { EServerUpdateState } from "../model/Server";
import { createPwaTest, serverAnswer, waitFor } from "../test-utils";

describe("ServerRepositoryTest", () => {
  test("the stream has the server read again", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: { canUpdate: true, commit: "abc1234" },
    });
    const app = await pwa.startSignedIn();
    const stopFollowing = await pwa.gateway.startFollowing();
    app.foreground.value = true;
    await waitFor(app.server.server, (it) => it !== undefined);
    await waitFor(app.chats.isStreamOpen, (it) => it);

    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: serverAnswer("Updated to abc1234.", "done"),
    });
    pwa.gateway.assistant.push({ type: "server" });

    const server = await waitFor(app.server.server, (it) => it?.update !== undefined);
    expect(server?.update).toEqual({ text: "Updated to abc1234.", state: EServerUpdateState.Done });
    app.foreground.value = false;
    await stopFollowing();
  });

  test("a reconnect's check has the server read again", async () => {
    const pwa = createPwaTest();
    pwa.gateway.assistant.internalApi.getServer = async () => ({
      data: serverAnswer("Updated to abc1234.", "done"),
    });
    const app = await pwa.startSignedIn();
    const stopFollowing = await pwa.gateway.startFollowing();

    app.foreground.value = true;

    const server = await waitFor(app.server.server, (it) => it?.update !== undefined);
    expect(server?.update).toEqual({ text: "Updated to abc1234.", state: EServerUpdateState.Done });
    app.foreground.value = false;
    await stopFollowing();
  });
});
