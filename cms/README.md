# Mealie catalogue CMS

A Cloudflare Worker that hosts the illustration catalogue used by the Mealie's app: ingredient and utensil images, their translations and aliases, a review queue and an admin UI. The app proposes names it cannot illustrate and downloads the published catalogue.

**Process all with AI** publishes new entries after their generated images pass validation. It also publishes aliases for entries already in the public catalogue. The AI can reject clearly unrelated requests at 95% confidence or higher. Ambiguous names, user-submitted photos and existing draft illustrations stay available for manual review. Images requested individually remain drafts until an administrator saves them.

You can run your own instance instead of using the public bank. The app and the CMS share only the contract in [`shared/catalogue-contract/`](../shared/catalogue-contract/); the CMS must not import from `src/` (enforced by `tests/codeBoundaries.test.ts` at the repository root).

## Prerequisites

- A Cloudflare account with Workers, D1, R2 and Rate Limiting available.
- Node.js and npm.
- A domain served by Cloudflare for the Worker route (or use a `workers.dev` route, see below).

All commands below run from the `cms/` folder.

```sh
npm ci
```

## Local development

```sh
npm run db:local   # apply the migrations to the local D1 database
npm run build      # build the admin UI into dist/
npm run dev        # wrangler dev on http://localhost:8787
```

Create `cms/.dev.vars` (git-ignored) with random values of at least 32 characters:

```ini
ADMIN_TOKEN=<random string, 32+ characters>
AUTOMATION_TOKEN=<another random string, 32+ characters>
```

Checks: `npm run check` (types) and `npm test`.

## Deploy your own instance

1. **Create the storage.** Create a D1 database and an R2 bucket in your account, for example with `npx wrangler d1 create mealie-catalogue` and `npx wrangler r2 bucket create mealie-catalogue-images`.
2. **Create your configuration.** `wrangler.jsonc` is a public template (its D1 id is all zeros). Copy it to `wrangler.production.jsonc`, which is git-ignored and used by `npm run deploy`, then edit the copy:
   - `d1_databases[0].database_id`: the id of your D1 database;
   - `r2_buckets[0].bucket_name`: your bucket name;
   - `routes`: your own custom domain, or remove it and set `"workers_dev": true` to use a `workers.dev` address;
   - `ratelimits`: the three bindings `CONTRIBUTION_LIMIT`, `AUTH_LIMIT` and `IMPORT_LIMIT`. Each `namespace_id` must be unique within your Cloudflare account, so change them if they collide with another Worker's.
   - keep `alias`: it makes `shared/` use the CMS's own `zod`, so `npm ci` in `cms/` is enough to deploy.
3. **Apply the migrations to the remote database.**

   ```sh
   npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
   ```

4. **Set the secrets** (each command prompts for the value):

   ```sh
   npx wrangler secret put ADMIN_TOKEN --config wrangler.production.jsonc
   npx wrangler secret put AUTOMATION_TOKEN --config wrangler.production.jsonc
   ```

5. **Deploy.**

   ```sh
   npm run deploy
   ```

Open the address of your Worker and sign in as described below.

### Authentication

These values are read by `src/auth.ts`:

| Name | Required | Purpose |
| --- | --- | --- |
| `ADMIN_TOKEN` | yes | Bearer token with the `admin` role. Must be at least 32 characters. |
| `AUTOMATION_TOKEN` | for the relay | Bearer token with the `automation` role, used by the relay. At least 32 characters. |
| `ACCESS_TEAM_DOMAIN` | optional | Your Cloudflare Access team URL (for example `https://<team>.cloudflareaccess.com`). The CMS checks the signature and issuer of the Access token against it. |
| `ACCESS_AUD` | optional | The Access application audience tag the token must carry. |
| `ACCESS_ADMIN_EMAIL` | optional | The one email address accepted as administrator when signing in through Access. |
| `PUBLIC_ORIGIN` | optional | The public origin of the CMS (for example `https://cms.example.org`). Set it when the Worker sits behind a tunnel or proxy, so the same-origin check on admin writes compares with the browser's origin. |

Without Access, the admin UI creates its own administrator account on first use: an existing administrator (the `ADMIN_TOKEN`) unlocks the setup for 15 minutes, then you choose an email and password. To put the CMS behind Cloudflare Access instead, set `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` and `ACCESS_ADMIN_EMAIL` together with `npx wrangler secret put <NAME> --config wrangler.production.jsonc`; the three must all be present for Access sign-in to be accepted.

Apply migration `0019_admin_session_activity.sql` before updating the Worker. Local administrators must sign in again. Their sessions expire after 30 minutes without interaction or 12 hours from sign-in, whichever comes first. Automatic dashboard refreshes leave the idle timer unchanged.

Setting any of the three Access variables disables local password setup, login and local session cookies. Configure all three together and verify the owner can sign in before switching traffic. To return to local accounts, remove all three. The separate admin and automation API tokens keep their existing roles. Restrict direct access to the origin and rotate those tokens independently.

If Access protects the whole domain, add a Bypass policy (or a separate Access application with a Bypass rule) for `/api/catalogue`, `/media/*` and `/api/contributions*`. The app reads the catalogue and images and sends contributions without signing in, its address check in Settings calls `/api/catalogue`, and other instances import your published images from `/api/catalogue` and `/media/*`. Without the bypass, Access answers these requests with its sign-in page and the app and importers fail.

Never commit `.dev.vars` or `wrangler.production.jsonc`.

## Where analysis and images run

Catalogue analysis (turning contributions into catalogue entries) and image generation can each run in one of three places. Choose per task in the admin UI (Settings).

| Place | Runs on | Offered when |
| --- | --- | --- |
| `cms` | The Worker itself, from Cron Triggers | The `LOCAL_EXECUTOR` variable is unset |
| `server` | A relay on the machine that hosts the CMS | `LOCAL_EXECUTOR` is `1` |
| `pc` | A relay on a PC you control | Always |

| Task | `cms` | `server` and `pc` |
| --- | --- | --- |
| Analysis | OpenAI, Anthropic, Gemini | Codex, Claude Code, Grok Build, OpenAI, Anthropic, Gemini |
| Images | OpenAI | Codex, Grok Build, OpenAI, Gemini |

API keys for OpenAI, Anthropic and Gemini are entered in Settings, under « Clés API ». They are stored in D1, write-only, and are sent only in request headers or to a relay with a claimed job. Codex, Claude Code and Grok Build use the subscription of the account signed in on the relay's machine. Grok Build images need an account with Imagine credits; like Gemini, Grok draws on a flat green background that the relay removes. Only relays that list Grok in their image claim receive Grok image jobs, so an older relay leaves them queued.

### In the CMS (`cms`)

Cron Triggers run the steps every minute. Self-hosters need these in `wrangler.production.jsonc`, then apply the migration and deploy:

```jsonc
"triggers": { "crons": ["* * * * *", "*/1 * * * *", "0-59 * * * *"] },
"images": { "binding": "IMAGE_TRANSFORM" }
```

```sh
npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
```

Migration 0014 replaces the former relay tables with a single `executors` table; migration 0015 drops the old tables. Wrangler applies every pending migration at once, so to keep the previous Worker running during the upgrade, move `migrations/0015_drop_old_relay_tables.sql` aside, apply migrations, deploy, put the file back and apply migrations again. Keep relays idle during the upgrade. Images in the CMS use OpenAI with a transparent background; the result is trimmed and padded to a 512×512 RGBA PNG by the Images binding. If Cloudflare rejects those cron expressions or your account's limit of five triggers, use `"*/2 * * * *"` for analysis and `"1-59/2 * * * *"` for images.

### On a relay (`server` or `pc`)

A relay polls the CMS for work, calls Codex, Claude Code, Grok Build or a provider API, and uploads the results. Update the relay to enable automatic rejection in bulk processing. It opens no inbound port, and jobs wait while it is off. Relays that predate this setting keep working as `pc`. They still handle images, and they only receive Claude batches whose model starts with `claude-`.

On Windows, install Node.js 22+ and the Codex CLI for your Windows account. Run `codex login`.
Open Settings → PC relay in the CMS and download the Windows ZIP. Extract it and run `Installer.cmd`.
Check that the displayed origin matches your CMS before entering the automation token and, if required, the Cloudflare Access service token pair.
The download contains the site address and the executable scripts, with no credentials. Reinstalling for the same origin reuses the saved credentials.
Use `Reconfigurer.cmd` to replace them. The installer checks the automation role before replacing the local configuration.
The CMS shows the last contact time and refreshes the status while the help is open.

For a source installation, run `npm ci` in `cms/` first, then:

1. Create `cms/.dev.vars.production`, a JSON file with at least `{ "AUTOMATION_TOKEN": "<the same token you set on the Worker>" }`. If the CMS is behind Cloudflare Access, add `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` for an Access service token.
2. Run the installer, passing your CMS address:

   ```powershell
   powershell -File scripts/install-codex-relay.ps1 -Origin https://your-cms.example.org
   ```

   Optional switches: `-SecretsFile <path>` to read the secrets elsewhere, `-NoStartup` to skip the Startup shortcut, `-NoStart` to install without launching the relay.

The installer copies the bundled relay and private configuration to `%LOCALAPPDATA%\MealieCatalogue\relay` and creates a desktop shortcut and a Windows Startup shortcut. The original source or download can then be moved. Set the configuration's `role` to `pc` (the default), or `"role": "server"` when the relay runs on the machine that hosts the CMS, which also needs `LOCAL_EXECUTOR=1` on the CMS. Engine and model choices are set in the CMS admin UI, not in the relay.

## Email notifications

The CMS can email you when users propose new foods, utensils or photos. It is off by default and configured in the admin UI: Réglages, then « Notifications par e-mail ». Mail is sent over SMTP from the Worker itself, with a Cron Trigger that runs every minute (the first of the three triggers above).

**Existing self-hosters:** upgrade in this order, from `cms/`, otherwise nothing is ever sent:

1. Apply the new D1 migration:

   ```sh
   npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
   ```

2. Add the three triggers to your own `wrangler.production.jsonc` (they are already in the `wrangler.jsonc` template), exactly as in the execution modes section above:

   ```jsonc
   "triggers": { "crons": ["* * * * *", "*/1 * * * *", "0-59 * * * *"] }
   ```

3. Deploy with `npm run deploy`.

Settings:

- **Recipient, sender address and name, SMTP server, username and password.** The recipient, sender address and server are required to enable notifications. The sender name is optional (default « Mealie CMS »; without one, mail shows the address only) and cannot contain `"` or `\`. Leave the username empty for a server without authentication.
- **Security and port.** TLS on port 465 (the default), or STARTTLS on port 587. Port 25 is blocked by Cloudflare Workers and is rejected by the CMS.
- **STARTTLS limitation.** With STARTTLS, if the server does not offer STARTTLS, the SMTP library carries on without encryption: the password and the message are sent in clear text. Prefer TLS on port 465 whenever your provider supports it.
- **Password.** Stored in D1 like the API keys, write-only: it is never shown again, and « Effacer le mot de passe » removes it. Providers such as Gmail do not accept your account password over SMTP: create an app password (this needs two-step verification) and use it here.
- **Rhythm.**
  - *Immédiat*: one email per run that finds new requests.
  - *Groupé toutes les N minutes*: at most one email every N minutes (5 to 1440, default 15).
  - *Récapitulatif quotidien*: one email a day, once the chosen local time has passed (default 08:00, time zone `Europe/Paris`; use an IANA time zone name). The daily digest is sent even when nothing is new, as long as requests are still pending.

Behaviour:

- Nothing is sent when no request is pending.
- A request already announced is not announced again (immediate and grouped rhythms).
- Enabling notifications marks the requests already pending as announced, so the existing backlog does not trigger a mail.
- After 3 consecutive failures, the CMS retries at most once every 15 minutes. The last send and the last error are shown in the panel.
- Notifications include HTML and plain text with pending totals and up to 20 new requests. Set `PUBLIC_ORIGIN` to the CMS origin without a trailing slash (for example `https://cms.example.org`) to link directly to Contributions after sign-in. Without it, notifications omit the link.
- « Envoyer un e-mail de test » sends a test message with the saved settings; save your changes first.

## Import from the public bank

A new instance can start from the published images of the public bank instead of generating everything:

1. Sign in to the CMS admin UI.
2. Open Réglages, then « Banque publique ».
3. Leave the address as `https://mealie-bank.pgnrd.fr` (the default) or enter another bank, then click « Importer les images manquantes ». Another CMS works too: give its address and the import reads its public catalogue.

Rules of the import:

- The public bank is a public R2 bucket, separate from the CMS that feeds it: a `catalogue.json` (published entries, without user photos) and `media/<hash>.png`. The panel imports 5 images every 30 seconds. A CMS used as a bank allows about 600 images per hour per importer (10 per minute); if it answers that the limit is reached, the panel shows « Limite atteinte, reprise dans N s », waits a minute and resumes by itself as long as the page stays open. « Arrêter », or leaving the page, stops after the batch in progress; running the import again skips what is already imported.
- Photos contributed by app users are never importable.
- Entries already present locally, matched by id or by name and in any status, are never touched.
- The imported entries are published when the import ends, even after « Arrêter ».

### Publish your own public bank (optional)

Add a second R2 bucket with public access (a custom domain, not `r2.dev`) and bind it as `PUBLIC_BANK` in `wrangler.production.jsonc`:

```jsonc
"r2_buckets": [{ "binding": "IMAGES", "bucket_name": "…" }, { "binding": "PUBLIC_BANK", "bucket_name": "your-public-bank" }]
```

Each minute the CMS mirrors a new publication there: missing images first (20 per run), then `catalogue.json`, then it removes images no longer published. Without the binding nothing is mirrored.

## Use your CMS in the app

In the app, open Settings, then Image source, choose « My CMS » and enter the https address of your CMS. The app then uses only that CMS's images; the photos bundled in the app remain as the fallback for anything it does not publish.
