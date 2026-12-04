import { describe, expect, test } from "bun:test";
import type { TCommandEntry } from "../../model/Commands";
import { usageChoices } from "../../model/Commands";
import { commandComposerState } from "./CommandComposer";

// usages as in packages/shared/src/commands.ts
const CATALOG: TCommandEntry[] = [
  {
    name: "connector",
    group: "Connectors",
    description: "",
    usage: "!connector list | !connector approve|reject CONNECTOR",
  },
  {
    name: "connector-auth",
    group: "Connectors",
    description: "",
    usage:
      "!connector-auth connect|disconnect|status CONNECTOR | !connector-auth token CONNECTOR TOKEN",
  },
  { name: "mcp-prompts", group: "Connectors", description: "", usage: "!mcp-prompts [CONNECTOR]" },
  {
    name: "mcp-prompt",
    group: "Connectors",
    description: "",
    usage: "!mcp-prompt CONNECTOR PROMPT [JSON_ARGUMENTS]",
  },
  {
    name: "calendar_add-write",
    group: "Calendar",
    description: "",
    usage: "!calendar_add-write CALENDAR_ID",
  },
  {
    name: "calendar_add-read",
    group: "Calendar",
    description: "",
    usage: "!calendar_add-read CALENDAR_ID",
  },
  { name: "ai-auth", group: "AI", description: "", usage: "!ai-auth login|status|logout PROVIDER" },
  { name: "update", group: "App", description: "", usage: "!update" },
  { name: "dashboard", group: "App", description: "", usage: "!dashboard" },
  { name: "app", group: "App", description: "", usage: "!app" },
];

function entry(name: string): TCommandEntry {
  const found = CATALOG.find((command) => command.name === name);

  if (found === undefined) {
    throw new Error(`no command ${name}`);
  }

  return found;
}

describe("CommandComposerTest", () => {
  test("usage choices are the fixed words after the command word, merged across forms", () => {
    expect(
      Object.fromEntries(CATALOG.map((command) => [command.name, usageChoices(command)])),
    ).toEqual({
      connector: ["list", "approve", "reject"],
      "connector-auth": ["connect", "disconnect", "status", "token"],
      "mcp-prompts": [],
      "mcp-prompt": [],
      "calendar_add-write": [],
      "calendar_add-read": [],
      "ai-auth": ["login", "status", "logout"],
      update: [],
      dashboard: [],
      app: [],
    });
  });

  test("palette lists the commands starting with the typed prefix, grouped in catalog order", () => {
    expect(commandComposerState("!C", CATALOG)).toEqual({
      kind: "palette",
      groups: [
        ["Connectors", [entry("connector"), entry("connector-auth")]],
        ["Calendar", [entry("calendar_add-write"), entry("calendar_add-read")]],
      ],
      typed: "c",
    });
    const all = commandComposerState("!", CATALOG);

    expect(all.kind === "palette" && all.groups.flatMap(([, entries]) => entries)).toEqual(CATALOG);
  });

  test("a full command word is recognised, with choices only until an argument follows", () => {
    const connector = entry("connector");

    expect(commandComposerState("!connector ", CATALOG)).toEqual({
      kind: "recognised",
      entry: connector,
      choices: ["list", "approve", "reject"],
    });
    expect(commandComposerState("!connector li", CATALOG)).toEqual({
      kind: "recognised",
      entry: connector,
      choices: [],
    });
  });

  test("an unknown word, plain text or an empty catalog offers nothing", () => {
    expect(commandComposerState("!weather", CATALOG)).toEqual({ kind: "none" });
    expect(commandComposerState("!conn x", CATALOG)).toEqual({ kind: "none" });
    expect(commandComposerState("connector", CATALOG)).toEqual({ kind: "none" });
    expect(commandComposerState("!connector", [])).toEqual({ kind: "none" });
  });
});
