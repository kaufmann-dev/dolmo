# Dolmo

[Run Locally](#run-locally) · [Using Dolmo](#using-dolmo) · [How It Works](#how-it-works) ·
[Configuration](#configuration) · [Authentication Setup](#authentication-setup) ·
[Coolify Deployment](#coolify-deployment) · [Development](#development) · [AGENTS.md][agents]

Dolmo is a live voice interpreter for people who do not share a language. Put one device on the
table, select the spoken languages, and Dolmo speaks each translation aloud in the other
languages (89 available; conversations live only in the open browser tab).

## Run Locally

You need Node 26, pnpm 12, Podman, an Anthropic API key, an ElevenLabs API key with Speech to
Text and Text to Speech access, and an OIDC client for sign-in (see
[Authentication Setup](#authentication-setup)).

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Create `.env` from `.env.example` and fill in every value (see
   [Configuration](#configuration)). Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`.

3. Start PostgreSQL (stores sign-in sessions and pinned languages) and apply migrations:

   ```bash
   podman run \
     --name postgres-sveltekit \
     --env POSTGRES_PASSWORD=postgres \
     --publish 5432:5432 \
     --volume postgres-sveltekit-data:/var/lib/postgresql/data \
     --detach \
     postgres:18-alpine
   pnpm drizzle-kit migrate
   ```

   This matches `DATABASE_URL="postgres://postgres:postgres@localhost:5432/postgres"`. Restart the
   existing container later with `podman start postgres-sveltekit`.

4. Start the app and open the URL Vite prints (normally `http://localhost:5173`):

   ```bash
   pnpm dev
   ```

5. Sign in, add at least two languages, press **Start conversation**, and allow microphone access.

## Using Dolmo

- **Languages**: Tap the flags of spoken languages (24 tiles shown initially; **Load more…**
  reveals all 89). Use **Pin** to keep up to 24 languages at the top of your account's list;
  numbers show playback order, and languages lock while a conversation runs.
- **Claude settings**: Open **Claude settings** on the setup screen to pick Opus 5.5, Sonnet 5.5,
  or Haiku 5.5 and an effort from `low` to `max`. Lower effort and smaller models answer faster;
  each turn displays Claude and voice latency.
- **Any spoken language**: Dolmo detects each speaker's language automatically, even if it is not
  selected, and translates into every selected language.
- **Conversation mode**: Listens continuously and ends a turn after about 1.5 seconds of silence
  (waiting up to 5 seconds if someone is still talking). Mutes the microphone while speaking;
  **Skip** cuts playback short and **Stop** returns to setup.
- **Push to listen**: Stays quiet until you hold the button (or **Space** on a computer), then
  translates the recorded clip. Useful in noisy places like a car; disabled while Dolmo translates
  or speaks.
- **Asking Dolmo**: Questions aimed at Dolmo ("what did he say?" or "what does that word mean?")
  are answered or replayed only in your language. Questions aimed at another person are translated
  as usual.
- **Replay and filtering**: Use the play button next to any translation to replay it. ElevenLabs
  filters coughs, filler words, and non-speech before Claude sees them.

## How It Works

Each turn passes through three services:

1. **Listening**: The browser streams the microphone to ElevenLabs Scribe v2 Realtime using a
   single-use server token (or records a clip for `/api/transcribe` in push-to-listen mode). API
   keys stay on the server.
2. **Deciding**: The server sends the utterance, session languages, and last 30 turns to Claude,
   which returns a validated decision (`translate`, `repeat`, `clarify`, or `ignore`; push-to-listen
   only translates). Opus 5.5 and Sonnet 5.5 use Anthropic's server-side refusal fallback;
   Haiku 5.5 shows an error on declined turns so they can be retried.
3. **Speaking**: The server synthesizes each output with ElevenLabs Eleven v4 Turbo, and the
   browser plays them sequentially and keeps the audio for replays.

## Configuration

All variables are required. Copy `.env.example` to `.env` for local development.

| Variable             | Purpose                                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`  | Anthropic API key for Claude.                                                                                                    |
| `ELEVENLABS_API_KEY` | ElevenLabs API key with Speech to Text and Text to Speech access.                                                                |
| `DATABASE_URL`       | PostgreSQL connection string for sign-in sessions and pinned languages.                                                          |
| `ORIGIN`             | Public base URL of the app, e.g. `http://localhost:5173`.                                                                        |
| `BETTER_AUTH_SECRET` | High-entropy secret (at least 32 characters) that signs sessions.                                                                |
| `OIDC_DISCOVERY_URL` | Full discovery document URL, e.g. `https://auth.example.com/.well-known/openid-configuration`; the issuer URL alone is rejected. |
| `OIDC_CLIENT_ID`     | Client ID of the Dolmo OIDC client.                                                                                              |
| `OIDC_CLIENT_SECRET` | Client secret of the Dolmo OIDC client.                                                                                          |

## Authentication Setup

Dolmo shows its own login screen; **Sign in** starts an OIDC Authorization Code flow with PKCE
against the configured provider, whose access policy decides who may use Dolmo. Sessions last
seven days and are never extended, and signing out also ends the provider session.

- Public Client: Off
- Callback URL: `/api/auth/callback/oidc`
- Logout Callback URL: `/login`
- Environment variables (all required): `OIDC_DISCOVERY_URL`, `OIDC_CLIENT_ID`,
  `OIDC_CLIENT_SECRET`, plus `BETTER_AUTH_SECRET`, `ORIGIN`, and `DATABASE_URL`; see
  [Configuration](#configuration).

## Coolify Deployment

- **Build Pack**: Railpack (no `railpack.json` needed; Node comes from `engines.node`, pnpm from
  `packageManager`, and Railpack runs `pnpm run build` and `pnpm run start`)
- **Base Directory**: `/`
- **Site type**: Dynamic
- **Ports Exposes**: `3000`
- **Post-Deployment Command**: `pnpm drizzle-kit migrate` (runs via `sh -c` in the app
  container)

Required environment variables. Mark every variable except `PROTOCOL_HEADER` and `HOST_HEADER`
as **Available during build**, because the build validates them:

- `ORIGIN`: `https://<your-domain>`
- `DATABASE_URL`: connection string of the PostgreSQL database
- `BETTER_AUTH_SECRET`: high-entropy session secret
- `OIDC_DISCOVERY_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`: the OIDC client (see
  [Authentication Setup](#authentication-setup))
- `ANTHROPIC_API_KEY`: Anthropic API key
- `ELEVENLABS_API_KEY`: ElevenLabs API key with Speech to Text and Text to Speech access
- `PROTOCOL_HEADER`: `x-forwarded-proto` and `HOST_HEADER`: `x-forwarded-host`, so the Node
  server sees the public HTTPS URL behind Coolify's proxy

Optional: `PORT` (default `3000`; keep it in sync with Ports Exposes).

## Development

| Command        | Purpose                                                            |
| -------------- | ------------------------------------------------------------------ |
| `pnpm dev`     | Start the Vite development server.                                 |
| `pnpm check`   | Run `svelte-check` (run `pnpm dev` or `pnpm build` once first).    |
| `pnpm lint`    | Run Prettier and ESLint checks.                                    |
| `pnpm format`  | Format all files with Prettier.                                    |
| `pnpm test`    | Run Vitest unit tests.                                             |
| `pnpm build`   | Build for production.                                              |
| `pnpm preview` | Preview the production build.                                      |
| `pnpm start`   | Serve the production build (`node build`; expects HTTPS in front). |

Paraglide generates `src/lib/paraglide` during `pnpm dev` and `pnpm build`, which is why
`pnpm check` needs one of them to run first. After changing the Better Auth configuration, run
`pnpm auth:schema` and `pnpm drizzle-kit generate`, then `pnpm drizzle-kit migrate`. See
[AGENTS.md][agents] for architecture and coding conventions.

[agents]: AGENTS.md
