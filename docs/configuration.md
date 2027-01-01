# Configuration

BellaClaw reads environment variables from `.env` through Bun.

Start with the example:

```bash
cp .env.example .env
```

Do not commit `.env` or anything under `.secrets/`.

## Default Setup

These values are required for the Discord + OpenCode Go quick start:

| Variable | Purpose |
| --- | --- |
| `DISCORD_TOKEN` | Discord bot token. Without it, Discord is disabled. |
| `TURSO_CONNECTION_URL` | libSQL/Turso database URL. |
| `TURSO_AUTH_TOKEN` | libSQL/Turso authentication token. |

The process can start without a messaging transport, but you need Discord or Signal to talk to
BellaClaw.

## AI and Web

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | — | Required when the active provider is `openrouter`. |
| `ANTHROPIC_API_KEY` | — | Required when the active provider is `anthropic`: a Claude Console API key, never a Claude subscription token. |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama server URL. |
| `BELLACLAW_EMBEDDING_BASE_URL` | `http://localhost:11434` | Ollama server for embeddings; Compose uses `http://ollama:11434`. |
| `BELLACLAW_EMBEDDING_MODEL` | `embeddinggemma-2:270m` | Ollama embedding model. Must return 768 dimensions. |
| `TAVILY_API_KEY` | — | Enables web search. |
| `BELLACLAW_AI_CREDENTIALS_PATH` | `.secrets/pi-auth.json` | Pi credential-store path. |

The default provider is `opencode-go`. You can ask BellaClaw in chat to switch between:

- `opencode-go`
- `openai-codex`
- `openrouter`
- `ollama`
- `anthropic`

`anthropic` runs on an API key of a Claude Console organization. A Claude Max or Ultra plan's
monthly API credits pay for it once that organization is linked in claude.ai under
Settings > Billing > API credits.

`opencode-go` and `openai-codex` use subscription OAuth instead of API keys. Log in from any
activated chat or from the app. `!ai-auth` needs `BELLACLAW_ACTIVATION_TOKEN`, because the login
is shared:

```text
!ai-auth login opencode-go
!ai-auth login openai-codex
!ai-auth status PROVIDER
!ai-auth logout PROVIDER
```

`login` replies with a link and a device code, then confirms in the same chat when the login
completes. OpenAI Codex device-code login may first need to be enabled in ChatGPT security
settings. All chats share one login per provider, stored in `BELLACLAW_AI_CREDENTIALS_PATH`.

BellaClaw refreshes stored logins every hour. When a provider rejects a refresh, or the selected
provider has no login, BellaClaw sends one alert to every activated chat with the command to run.

## Embeddings

The default model is `embeddinggemma-2:270m`: EmbeddingGemma 2, text only, Q8_0, 768 dimensions.

Stored fact vectors only match the model that created them. To switch models, set
`BELLACLAW_EMBEDDING_MODEL` in `.env`, then rebuild. The rebuild pulls the model from the Ollama
library, then re-embeds every fact.

```bash
# Compose: stops the assistant, rebuilds, recreates it from the current image
bun run server:rebuild-embeddings

# Local: stop the assistant first
bun run embeddings:rebuild
```

- The new model must also return 768 dimensions.
- The task prefixes and search cutoffs are tuned for EmbeddingGemma 2. Another model needs new
  values in `services/embedding` and `services/memory`.
- EmbeddingGemma 2 needs Ollama 0.40.4 or newer.
- If the rebuild fails, the stored vectors stay unchanged and the assistant stays stopped. Fix the
  cause and run it again, or run `podman compose start bellaclaw` to go back to the previous
  container.
- If the rebuild succeeds and only the restart fails, the vectors have already changed. Run
  `podman compose up -d --force-recreate bellaclaw`, and do not start the previous container.
- When deploying a model change with new code, build first and rebuild instead of running
  `server:update`, so new code never runs against old vectors.

## Messaging

| Variable | Default | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | — | Enables Discord when non-empty. |
| `SIGNAL_ENABLED` | `false` | Enables Signal when set to `true`. |
| `SIGNAL_PHONE_NUMBER` | — | Signal account phone number. Required when Signal is enabled. |
| `SIGNAL_CLI_RPC_URL` | — | `signal-cli-rest-api` URL. Required when Signal is enabled. |
| `BELLACLAW_ACTIVATION_TOKEN` | — | Shared activation token. Blank disables the gate and closes registration by code in the app. |
| `BELLACLAW_AUTO_UPDATE` | `false` | `true` checks `main` daily and updates the Compose deployment. See [Deployment](deployment.md#self-update). |

See [Messaging](messaging.md) for setup steps.

## Google Calendar

Calendar needs a service-account key at `.secrets/google-calendar-service-account.json`. Without it,
BellaClaw starts with calendar features unavailable.

The writable calendar is configured per chat with the `!calendar_add-write CALENDAR_ID` command, not
through an environment variable.

See [Google Calendar](google-calendar.md).

## Behavior Logs

| Variable | Default | Purpose |
| --- | --- | --- |
| `BELLACLAW_LOG_DB_PATH` | `./bellaclaw-logs.db` on the host | Behavior-log SQLite path. |
| `BELLACLAW_LOG_VIEWER_HOSTNAME` | `127.0.0.1` | Standalone viewer bind address. |
| `LOG_CHATID_HMAC_KEY` | Generated beside the database | Key used to hash chat IDs in logs. |

Inside the container, the default database is `/app-data/bellaclaw-logs.db`.

Compose also sets internal paths and safety boundaries. You normally should not override
`BELLACLAW_LOG_DB_ROOT` or `BELLACLAW_AI_CREDENTIALS_PATH` there.

See [Behavior Logs](behavior-logs.md).

## Gateway

| Variable | Default | Purpose |
| --- | --- | --- |
| `BELLACLAW_GATEWAY_PUBLIC_URL` | — | Public HTTPS origin of the gateway. Builds the `!app` links and is checked against the browser's `Origin`. |
| `BELLACLAW_GATEWAY_SECRET` | — | Shared secret. Signs link tokens and authenticates the gateway to the assistant's internal listener. |
| `BELLACLAW_GATEWAY_HOSTNAME` | `127.0.0.1` | Gateway bind address. Compose sets `0.0.0.0` inside the container. |
| `BELLACLAW_GATEWAY_PORT` | `8988` | Gateway listen port. |
| `BELLACLAW_GATEWAY_DB_PATH` | `.data/dashboard.db` in the repository | Gateway SQLite file for accounts, sessions and chat links. |
| `BELLACLAW_INTERNAL_API_HOSTNAME` | `127.0.0.1` | Assistant's internal listener bind address. Compose sets `0.0.0.0` inside the container. |
| `BELLACLAW_INTERNAL_API_PORT` | `3081` | Assistant's internal listener port. Never expose it. |
| `BELLACLAW_INTERNAL_API_URL` | `http://127.0.0.1:3081` | Where the gateway reaches the internal listener. |
| `BELLACLAW_APP_MEDIA_DIR` | `.data/app-media` in the repository | Where the assistant keeps images uploaded from the app. |

The assistant and the gateway both read the public URL and the secret. Leave either blank to
disable the gateway. Compose sets `BELLACLAW_INTERNAL_API_URL` and `BELLACLAW_GATEWAY_DB_PATH`,
and `BELLACLAW_APP_MEDIA_DIR` to `/app-data/app-media` on the assistant's data volume.

See [Gateway](gateway.md).

## Push

| Variable | Default | Purpose |
| --- | --- | --- |
| `BELLACLAW_FCM_CREDENTIALS_PATH` | — | Firebase service-account JSON key for FCM. Blank, or no file at the path, turns push off. |
| `BELLACLAW_FCM_URL` | `https://fcm.googleapis.com` | Where the assistant sends FCM messages. Change it only for a test endpoint. |
| `BELLACLAW_VAPID_KEY_PATH` | `.secrets/vapid-key.json` in the repository | The assistant's VAPID key pair for Web Push, created there on the first boot with a gateway public URL. |

Only the assistant reads them. Compose sets the path to
`/app/.secrets/fcm-service-account.json`, so the key goes to `.secrets/fcm-service-account.json`;
the gateway and log-viewer containers get none of these variables and no `.secrets` mount.

FCM push reaches the Android app and needs the FCM credential. Web Push reaches browsers and needs
`BELLACLAW_GATEWAY_PUBLIC_URL`, which names the sender in each message's VAPID JWT. Keep the VAPID key file: a
new key ends every browser's subscription until the PWA next starts and subscribes again. The
gateway hands the public key to the PWA in its account answers. The assistant logs at boot whether each is on. See
[Gateway](gateway.md#the-app).
