# Development

## Install

```bash
bun install
cp .env.example .env
```

Fill in `.env` as described in [Configuration](configuration.md).

## Run

Start the apps once:

```bash
bun run start
```

Start the apps with file watching:

```bash
bun run dev
```

Run one workspace from the repository root:

```bash
bunx turbo run dev --filter=@bellaclaw/assistant
bunx turbo run dev --filter=@bellaclaw/log-viewer
```

## PWA

The gateway serves the PWA at `/`. Run the gateway with
`bun run dev` (or alone: `bunx turbo run dev --filter=@bellaclaw/gateway`) and open
`http://localhost:8988/` (`BELLACLAW_GATEWAY_PORT`). Its session cookie is `__Host-` and
`Secure`, which browsers accept on `http://localhost` only, so use that name, not `127.0.0.1` or
a LAN address. Chrome 133 (an emulator's) still refuses it there with "InvalidPrefix"; newer
Chrome accepts it. Set `BELLACLAW_GATEWAY_PUBLIC_URL` to the same origin, or writes answer 403.

To open it on an Android emulator or a phone on USB, forward the port and open
`http://localhost:8988/` in Chrome there:

```bash
adb reverse tcp:8988 tcp:8988
```

`bun run dev` bundles the PWA again on every page load and every request for `/sw.js`, but the
service worker serves the page it cached: after an edit, reload, then tap Reload on "A new version
is ready". DevTools'
Application tab can also bypass the worker.

The PWA's wording and colours come from the Android app. After changing `strings.xml` or
`Color.kt`, write the PWA's copies again:

```bash
bun run pwa:tokens
```

It writes `apps/gateway/src/pwa/strings.ts`, `ui/theme/tokens.css` and `manifest.webmanifest`. A
gateway test fails while they are stale.

## Signal Simulator

Hold real conversations with the assistant from the shell, with no Signal account:

```bash
bun run dev:sim          # containers, migrations, sim + log viewer + assistant
bun run sim              # lists the commands
```

It needs Podman. Models, connectors and embeddings are real; the database, notes vault and behavior logs
are throwaway and live in `~/.config/bellaclaw-sim`, never in `.env` or your production data. The
first conversation asks you to log in to a model provider once. Steps and commands:
[`.agents/skills/signal-sim/SKILL.md`](../.agents/skills/signal-sim/SKILL.md).

## Test

Run everything:

```bash
bun run test
```

Run one file:

```bash
bun test --cwd apps/assistant src/services/memory/index.test.ts
```

Run matching tests:

```bash
bun test --cwd apps/assistant --test-name-pattern "my case"
```

## Check Code

Type-check:

```bash
bun run typecheck
```

Check formatting and lint rules:

```bash
bun run check
```

Apply safe formatting and lint fixes:

```bash
bunx @biomejs/biome check . --write
```

The assistant owns its Drizzle test preload. Behavior-log and viewer tests run independently and do
not initialize the assistant database.

## GitHub Actions

- Tests + lint: PRs and pushes to `main`.
- Bun: version from `package.json`; frozen installs, lifecycle scripts disabled.
- PR security: OpenCode Go, `opencode-go/glm-5.3-flash`, `max`.
- Security review skips drafts, forks, and Dependabot PRs.
- Setup: install OpenCode GitHub App; set `OPENCODE_API_KEY` Actions secret to Go API key.
- Findings: PR comments only; no workflow failure.
