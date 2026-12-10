# Rules

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

# Project

## Purpose

Small Bun + TypeScript assistant monorepo. Prefer small, targeted changes that preserve the current workspace boundaries and naming style.

BellaClaw is designed for a single human user interacting at normal conversational pace. Evaluate
concurrency and background processing under this human usage model.

The Android app and the PWA (`apps/gateway/src/pwa`) are twins: load the `app-parity` skill before changing either.

## Commands

- Install dependencies: `bun install`
- Start both apps: `bun run start`
- Dev/watch both apps: `bun run dev`
- Run one app: `bunx turbo run dev --filter=@bellaclaw/assistant`
- Run all tests: `bun run test`
- Run one test file: `bun test --cwd apps/assistant src/services/memory/index.test.ts`
- Run tests by name: `bun test --cwd apps/assistant --test-name-pattern "my case"`
- Typecheck: `bun run typecheck`
- Biome check: `bun run check`
- Biome auto-fix: `bunx @biomejs/biome check . --write`
- After edits, run Biome auto-fix and Biome check on changed files when possible, instead of whole repo.

## Naming Conventions

- Type aliases: `T*` prefix (e.g. `TFact`, `TOption<T>`)
- Enums: `E*` prefix (e.g. `EConfigKey`, `EModelPurpose`)
- Zod schemas: `S*` prefix (e.g. `SPreparedFact`, `SConversationMessage`)
- Singleton accessor: `public static get instance()` — always this name, no variants

## Database Access

All database work goes through `DatabaseConnector.instance.run((db) => ...)`, one queue for the whole connection. Services keep no queue of their own for the database and use only the `db` handle the callback receives.

- `run` is not re-entrant: a callback or transaction body must never call `run` again, directly or through another service's method. Pass `db` to helpers instead.
- Keep model, embedding, network and subprocess calls outside the callback.
- `DatabaseConnector.instance.database` is for tests and standalone scripts only.

## Migration Snapshots

`packages/database/migrations/meta` keeps one snapshot: the newest. The pre-commit hook (`.githooks/pre-commit`, enabled by `bun install`) deletes the older ones, so the commit after a `drizzle-kit generate` also removes the previous snapshot. Leave that deletion in the commit.

- `_journal.json` and every `.sql` file stay.
- Before `drizzle-kit drop` on a committed migration, restore the previous snapshot from git history: drop removes the newest one, and with none left the next generate recreates every table.

## Zod Usage

Always use `safeParse` and branch on `.success` — never use `.parse` (throws on failure).

## AI Tool Schemas

- AI tool and MCP schemas: `@earendil-works/pi-schema` builders.
- Name schemas `S*`; type arguments with `Static<typeof SArguments>`.
- Validate with `compile(schema, { formats })`. Without `formats`, `format` is only an annotation.
- Zod: everything else (persistence, settings, logging, memory, config).

## Environment Variables

Use `Bun.env.*` — never `process.env`.

## Logging

- In classes: use `private logger = createLogger("PREFIX")` and call `this.logger.info/warning/error/message()`
- Outside classes: import and use the `logger` utility directly
- Never use raw `console.log` inside service files

## Tool Definitions Pattern

Each tool lives in its own directory under `apps/assistant/src/services/ai/tools/`:

```
apps/assistant/src/services/ai/tools/<tool-name>/
  index.ts         — exports one `defineTool()` object
  instructions.xml — detailed instructions for the AI on when/how to use the tool
  index.test.ts    — tests, when the tool has them
```

- `index.ts`: `defineTool({ name, label, description, schema, instructions, mode, execute })` with an `S*` pi-schema schema and `import instructions from "./instructions.xml" with { type: "text" }`. `defineTool` validates arguments and wraps the result; `execute(context, args, signal)` returns plain data. Treat tool arguments as structured data. Pi validates shape; keep cross-field domain validation in `execute` and throw descriptive errors. Never apply `JSON.parse` to tool arguments.
- `instructions.xml`: XML format with `<purpose>`, `<tool>`, `<usage_rules>`, and `<examples>` sections.
- Agents pick tools by reference in the `AGENTS` table in `apps/assistant/src/services/ai/agents/index.ts`.

## Scope Rules

- Do not introduce any shims or compatibility layers. It is work in progress app
- Do not change anything not directly asked.
- If you find errors that are caused by current task changes, ask for permission to fix them
- Do not modify stub methods (those with `throw "Not implemented"`) unless explicitly asked to implement them.
- NEVER use types cast - 'as Type' - outside of tests
- Instead of `some-type | undefined` use `TOption<some-type>`
- Prefer braces even if statement has one line
    ```
    if (true) {
        return undefined
    }
    ```
- Avoid ternary operators. Prefer explicit `if`/`else` statements for conditional logic.
- Do not add single-use helper functions for trivial logic. Keep one-off predicates, transforms, and short code blocks inline. Extract only when the helper names a distinct domain concept, isolates a separate concern, or replaces a bulky/noisy block.
