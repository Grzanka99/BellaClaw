import { expect, test } from "bun:test";
import { createAssistantDatabase, createTestApp, registerApp } from "./test-utils";

test("only an upload may carry a body over 64 KiB", async () => {
  const database = await createAssistantDatabase();

  try {
    const { app, sendApp, assistant, store } = createTestApp(":memory:", database.reader);
    const alice = await registerApp(sendApp, store, "alice");
    const conversationKey = encodeURIComponent(`bella:${alice.publicId}`);
    const large = new Uint8Array(65_537);
    const post = (path: string) =>
      app.request(path, {
        method: "POST",
        // as the server receives it; a request built here has no such header
        headers: {
          Authorization: `Bearer ${alice.token}`,
          "Content-Type": "image/png",
          "Content-Length": String(large.byteLength),
        },
        body: large,
      });

    const message = await post(`/api/conversations/${conversationKey}/messages`);
    expect([message.status, await message.json()]).toEqual([
      413,
      { error: "Request body too large" },
    ]);
    expect((await post(`/api/conversations/${conversationKey}/media`)).status).toBe(200);
    expect(assistant.uploads).toHaveLength(1);

    // a chunked body declares no length
    const chunked = await app.request(`/api/conversations/${conversationKey}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "application/json" },
      body: new Blob([
        JSON.stringify({ clientMessageId: "m-1", text: "a".repeat(65_537) }),
      ]).stream(),
    });
    expect(chunked.status).toBe(400);
    expect(assistant.sends).toHaveLength(0);
  } finally {
    await database.remove();
  }
});

test("every answer carries the isolation headers; an API answer is never cached and runs nothing, and keeps its own type", async () => {
  const database = await createAssistantDatabase();

  try {
    const { app, sendApp, store } = createTestApp(":memory:", database.reader);
    const alice = await registerApp(sendApp, store, "alice");
    const conversationKey = encodeURIComponent(`bella:${alice.publicId}`);
    const upload = await app.request(`/api/conversations/${conversationKey}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}`, "Content-Type": "image/png" },
      body: new Uint8Array([1, 2, 3]),
    });
    const { id } = await upload.json();

    const page = await app.request("/");
    const stream = await sendApp("HEAD", "/api/stream", undefined, alice.token);
    const media = await sendApp(
      "GET",
      `/api/conversations/${conversationKey}/media/${id}`,
      undefined,
      alice.token,
    );
    const api = [
      await sendApp("GET", "/api/me", undefined, alice.token),
      await app.request("/api/me"),
      await app.request("/api/nothing-here"),
      // refused by the Origin rule
      await app.request("/api/model", { method: "PUT", body: "{}" }),
      stream,
      media,
    ];

    for (const response of [page, ...api]) {
      expect(response.headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
      expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
      expect(response.headers.get("Permissions-Policy")).toContain("camera=(), display-capture=()");
      expect(response.headers.get("Permissions-Policy")).toContain("geolocation=()");
      expect(response.headers.get("Permissions-Policy")).toContain("microphone=()");
      expect(response.headers.get("Strict-Transport-Security")).toBe("max-age=63072000");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }

    expect(api.map((response) => response.status)).toEqual([200, 401, 404, 403, 200, 200]);

    for (const response of api) {
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Content-Security-Policy")).toBe(
        "default-src 'none'; frame-ancestors 'none'; sandbox",
      );
    }

    expect(await page.text()).toBe("client");
    expect(stream.headers.get("Content-Type")).toBe("text/event-stream");
    expect(media.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await media.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  } finally {
    await database.remove();
  }
});
