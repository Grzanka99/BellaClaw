import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

// what the PWA's CSP and Trusted Types refuse, or what would need them weakened: markup from strings,
// code from strings, and inline styles and scripts
const SINKS = [
  /\binnerHTML\b/,
  /\bouterHTML\b/,
  /\binsertAdjacentHTML\b/,
  /\bdangerouslySetInnerHTML\b/,
  /\bdocument\.write/,
  /\beval\s*\(/,
  /\bnew\s+Function\b/,
  /\bstyle\s*=/,
  /<style\b/,
  /<script(?![^>]*\bsrc=)[^>]*>/,
];

test("no PWA source builds markup or code from strings or styles inline", () => {
  const offences: string[] = [];

  for (const entry of readdirSync(import.meta.dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);

    if (!entry.isFile() || !/\.(ts|tsx|html|css)$/.test(entry.name) || path === import.meta.path) {
      continue;
    }

    const text = readFileSync(path, "utf8");

    for (const sink of SINKS) {
      if (sink.test(text)) {
        offences.push(`${relative(import.meta.dir, path)}: ${sink}`);
      }
    }
  }

  expect(offences).toEqual([]);
});
