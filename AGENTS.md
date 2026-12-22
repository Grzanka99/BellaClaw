# BellaClaw

Bun + TypeScript assistant monorepo. Assess concurrency and background work for one user chatting at a normal pace.

Load `app-parity` before changing Android or the PWA (`apps/gateway/src/pwa`). Keep them in sync.

## Development

- `bun run start` and `bun run dev` run assistant, gateway and log-viewer. For one app, use `bunx turbo run dev --filter=@bellaclaw/assistant`.
- `bun run test` covers Turbo workspaces. Run Android Gradle tests separately.
- Target tests with `bun test --cwd apps/assistant src/services/memory/index.test.ts` or `--test-name-pattern "my case"`.
- Typecheck with `bun run typecheck`. For repo-wide checks, use `bun run check`. Prefer Biome on changed files when possible. Run `bunx @biomejs/biome check --write <files>`, then repeat without `--write`.

## Code

- Keep changes small and within scope. Preserve workspace boundaries and naming. No shims or compatibility layers. Leave `throw "Not implemented"` stubs untouched unless explicitly asked to implement them.
- Prefix type aliases with `T`, enums with `E`, schemas with `S`. Use `public static get instance()` for singletons.
- Use `TOption<T>` for `T | undefined`. Allow `as Type` only in tests.
- Prefer braces even for one line. Prefer `if`/`else` over ternaries.
- Keep trivial one-offs inline. Extract helpers to name domain concepts, isolate concerns or simplify bulky code.
- Use `Bun.env`, never `process.env`.
- In classes, use `private logger = createLogger("PREFIX")`. Elsewhere, import `logger`. Use `info`, `warning`, `error` or `message`. Never use `console.log` in services.

## Database

- Use `DatabaseConnector.instance.run((db) => ...)`. The connection owns the only queue. Pass its `db` to helpers. Never nest `run`, even indirectly inside callbacks or transactions.
- Keep model, embedding, network and subprocess calls outside callbacks. Reserve `DatabaseConnector.instance.database` for tests and standalone scripts.
- `bun install` enables `.githooks/pre-commit`. After `drizzle-kit generate`, commit its deletion of older snapshots in `packages/database/migrations/meta`. Keep the newest snapshot, `_journal.json` and all SQL files.
- Before `drizzle-kit drop` on a committed migration, restore the previous snapshot from Git. Otherwise the next generation recreates every table.

## Validation and AI tools

Use `@earendil-works/pi-schema` builders for AI tools and MCP. Type arguments with `Static<typeof SArguments>`. Validate with `compile(schema, { formats })`. Without `formats`, format checks are skipped.

Elsewhere use Zod. Call `safeParse` and check `.success`. Never use `.parse`.

Each tool lives in `apps/assistant/src/services/ai/tools/<tool-name>/` with optional tests in `index.test.ts`.

- In `index.ts`, export one `defineTool({ name, label, description, schema, instructions, mode, logSafe, execute })`.
- Use `import instructions from "./instructions.xml" with { type: "text" }`. Include `<purpose>`, `<tool>`, `<usage_rules>` and `<examples>`.
- `defineTool` validates argument shape and wraps results. In `execute(context, args, signal)`, use structured arguments directly, never `JSON.parse`. Check cross-field rules, throw descriptive errors and return plain data.
- Reference tools in `AGENTS` in `apps/assistant/src/services/ai/agents/index.ts`.
