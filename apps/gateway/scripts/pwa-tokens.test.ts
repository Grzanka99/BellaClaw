import { expect, test } from "bun:test";
import { renderAll } from "./pwa-tokens";

test("the PWA's strings, tokens and manifest match the Android app; `bun run pwa:tokens` writes them", async () => {
  for (const file of await renderAll()) {
    expect(await Bun.file(file.path).text(), file.path).toBe(file.text);
  }
});
