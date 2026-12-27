# Dolmo

[Run Locally](#run-locally) · [Using Dolmo](#using-dolmo) · [How It Works](#how-it-works) ·
[Configuration](#configuration) · [Authentication Setup](#authentication-setup) ·
[Coolify Deployment](#coolify-deployment) · [Development](#development) · [AGENTS.md][agents]

Dolmo is a live voice interpreter for people who do not share a language. Put one device on the
table, select the spoken languages, and Dolmo speaks each translation aloud in the other
languages (78 available; conversations live only in the open browser tab).

## Run Locally

You need Node 26, pnpm 12, Podman, a [Gemini API key](https://aistudio.google.com/apikey), and an
OIDC client for sign-in (see [Authentication Setup](#authentication-setup)).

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
  reveals all 78). Use **Pin** to keep up to 24 languages at the top of your account's list;
  numbers show playback order, and languages lock while a conversation runs.
- **Any spoken language**: Dolmo recognizes the spoken language itself, even if it is not selected,
  and translates into every other selected language.
- **Hold to talk**: Hold the button (or **Space** on a computer) while you speak and let go to hear
  the translation. Holding it while Dolmo speaks interrupts Dolmo.
- **Hands-free**: Dolmo listens all the time and translates after a pause of about 1.4 seconds. The
  microphone is off while Dolmo speaks.
- **Voice**: **Speaker's own** copies the voice of whoever is speaking; get everyone's consent where
  the law requires it. **One voice** speaks every translation in the same preset voice.
- **During a conversation**: Text appears while someone speaks. **Skip** cuts Dolmo short, the play
  button repeats a translation, and **Stop** ends the conversation and discards it.

## How It Works

[Gemini 4 Live Translate](https://aistudio.google.com/docs/live-api/live-translate) hears speech and
returns translated speech and text over one connection, already while the person is speaking.

1. **Listening**: The browser records a turn, from pressing to releasing the button or from the
   first word to the pause. Speech detection runs in the browser, so only speech is sent.
2. **Translating**: The browser streams the turn to one Gemini connection per selected language,
   opened with a single-use token from the server. The API key stays on the server. Each connection
   leaves out what is already in its language, so if someone switches languages within a turn, it
   translates only the other part.
3. **Speaking**: After the turn, the browser plays the translations one after another and keeps them
   for replays.

Gemini bills every connection for the speech it hears and for the speech it returns. At the
[prices](https://aistudio.google.com/docs/pricing#gemini-4-live-translate) of December 2026, one
minute of speech costs about $0.04 with two languages and $0.08 with three. On the free tier, Google
may use the audio to improve its products.

## Configuration

All variables are required. Copy `.env.example` to `.env` for local development.

| Variable             | Purpose                                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `GEMINI_API_KEY`     | Gemini API key for live translation.                                                                                             |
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
- `GEMINI_API_KEY`: Gemini API key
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
