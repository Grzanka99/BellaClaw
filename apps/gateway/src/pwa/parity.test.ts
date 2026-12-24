import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

// the PWA is the Android app's twin: see .agents/skills/app-parity/SKILL.md
const ANDROID = join(import.meta.dir, "../../../android/app/src");
const ANDROID_UI = join(ANDROID, "main/java/one/scary/bellaclaw/ui");
const ANDROID_TESTS = join(ANDROID, "test");

// Android test classes with no twin in the PWA, each with its reason
const ANDROID_ONLY_TESTS: Record<string, string> = {
  ApiClientTest:
    "bearer token and a chosen server; the PWA's requests carry the cookie to the page's origin",
  SessionStoreTest:
    "the token and server kept on disk; the PWA keeps no session, the cookie is HttpOnly",
  PushDecryptionTest: "the app decrypts RFC 8291 itself; in the PWA the browser does",
  UpdateRepositoryTest:
    "the app updates itself from a GitHub release; the browser loads a new PWA on reload",
  ListsScreenTest:
    "drives the Compose screen under Robolectric; the PWA tests its screens' state, not their DOM",
};

function folders(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

test("every feature folder of Android's ui has its twin under pwa/ui", () => {
  expect(folders(join(import.meta.dir, "ui"))).toEqual(folders(ANDROID_UI));
});

test("every Android test class has a describe of its name in the PWA, or a listed reason", () => {
  const androidClasses = readdirSync(ANDROID_TESTS, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith("Test.kt"))
    .map((entry) => entry.name.slice(0, -".kt".length));

  const pwaDescribes = readdirSync(import.meta.dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.test\.tsx?$/.test(entry.name))
    .flatMap((entry) => [
      ...readFileSync(join(entry.parentPath, entry.name), "utf8").matchAll(
        /describe\("(\w+Test)"/g,
      ),
    ])
    .map((match) => match[1]);

  const expected = androidClasses.filter((name) => !(name in ANDROID_ONLY_TESTS)).sort();

  expect([...new Set(pwaDescribes)].sort()).toEqual(expected);
  expect(Object.keys(ANDROID_ONLY_TESTS).filter((name) => !androidClasses.includes(name))).toEqual(
    [],
  );
});
