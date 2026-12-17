# Mealie Mobile push relay

The relay sends household notifications ("Item added", "Recipe added"…) from one member's phone to the other members' phones through the Expo push service. Every build of Mealie Mobile uses the public relay `https://push-mealie.pgnrd.fr` unless the user enters another address in **Settings → Notifications → Notification relay**.

You can run your own relay from this folder, either as a Docker container or as your own Cloudflare Worker. Both run the same code.

## How it decides who belongs to a household

The phone always contacts the relay over HTTPS. The relay checks `GET /api/app/about` only for potentially public HTTPS addresses in `X-Mealie-Instance`. It caches a successful check for an hour.

| What the relay sees | Mode | What the phone sends |
| --- | --- | --- |
| A Mealie answers over HTTPS | **verified** | its Mealie session token. The relay reads `/api/users/self` and `/api/households/members` with it, in memory, for that request only |
| Nothing usable (LAN, VPN, Tailscale, auth proxy, timeout) | **household channel** | two opaque channel parts and the user ID. No Mealie token |
| An HTTP address, including a private DNS name | **household channel** | the phone talks directly to Mealie on its own network. The relay never contacts the HTTP server |

- Verified channels are keyed on the Mealie address plus the household. Household channels are keyed on the household only, so members using a LAN IP and members using a VPN address share notifications.
- The two kinds never mix. A household channel cannot subscribe to a verified channel. Members who want to share a verified channel must use the same public HTTPS Mealie address.
- Lock screen previews can include display names, titles, list and date. Shopping assignments, unassignments and moves into or out of the cart are opt-in. Only people with an assigned item on that list after the change are eligible, including items in the cart. The app supplies per-event hashes of the assignees’ user IDs. The relay intersects these with eligible household devices and their preferences. Missing recipients never trigger a household broadcast. The list snapshot comes from the sending app. Assignment alerts can include the assignee’s display name. The relay sends them through Expo and clears preview labels on acceptance or discard. Opening a notification retrieves only its destination (screen, recipe slug, list or date).
- In an open channel, phones derive a shared capability from authenticated Mealie data. The relay rejects raw group and household IDs. It cannot independently verify membership or the claimed sender. Anyone who obtains the capability or can reconstruct its inputs can join and publish. Keep headers out of logs. Roster changes rotate channels but cannot guarantee revocation of a former member who retained those inputs. Household-management notifications ("Member joined") remain unavailable here.
- Upgrade the phones first. They can use the existing relay with the new channel values. Older phones stay on isolated legacy channels until the relay upgrade blocks legacy requests. On refresh the app automatically re-enrols an enabled phone using its installation secret. The relay discards pending messages when that installation moves.

## Run with Docker

From the repository root:

```sh
docker build -f push-relay/Dockerfile -t mealie-push-relay .
docker run -d --name mealie-push-relay -p 8090:8090 -v mealie-push-data:/data --restart unless-stopped mealie-push-relay
```

or `docker compose -f push-relay/compose.yaml up -d`.

| Variable | Default | |
| --- | --- | --- |
| `PUSH_PUBLIC_URL` | empty | Public HTTPS base URL for self-hosted Node photo downloads. Leave unset for text only. Workers use the incoming HTTPS origin. |
| `PUSH_DATABASE` | `/data/push.sqlite` | SQLite file (Node 24 `node:sqlite`); migrations apply on start |
| `PUSH_PORT` / `PUSH_BIND` | `8090` / `0.0.0.0` | |
| `EXPO_ACCESS_TOKEN` | empty | see below |
| `PUSH_TRUST_PROXY` | empty | `1` behind a reverse proxy: limit client events by the first `X-Forwarded-For` address instead of the proxy's |

`GET /health` answers `{"ok":true}`. Put the relay behind your HTTPS reverse proxy and enter its HTTPS address in the app. This also protects the installation secret and channel headers when Mealie runs on a private network.

The Docker relay checks that a Mealie address resolves only to public IP addresses before reading it, so it cannot be used to probe your network. A Mealie on your LAN is therefore served in household-channel mode, like on the public relay.

## Run as your own Cloudflare Worker

```sh
cd push-relay
npm ci
npx wrangler d1 create mealie-push
cp wrangler.jsonc wrangler.production.jsonc   # set database_id and, if you want, a route or custom domain
npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
npm run deploy
```

A Cron Trigger runs every minute to retry failed sends and read Expo receipts 15 minutes after sending. New events are sent right away. `EVENT_LIMIT` (Workers Rate Limiting) caps client events per household channel; remove it from the config if your plan lacks it.

## Photo delivery

Apply migration `0003_notification_photos.sql` before deploying the Worker. Node applies it on startup. The relay accepts separate JPEG portraits and item thumbnails (JPEG photos or transparent PNG cutouts). Each image gets its own random HTTPS URL, available to anyone with the link for up to two hours. For household updates with a portrait, iOS receives the sender’s display name and a household-specific opaque identifier for the communication notification. Keep those paths out of logs and caches. A failed photo download leaves the text and tap destination intact.

## Expo access token and enhanced push security

The relay sends through Expo for the Mealie Mobile app's Expo project. By default Expo accepts sends without an access token. If that project ever turns on Expo's *enhanced push security*, Expo rejects every send without the project owner's token (`UNAUTHORIZED`), and only the public relay could keep sending. Self-hosted relays depend on it staying off. `EXPO_ACCESS_TOKEN` exists for forks that build the app under their own Expo project and turn it on.

## API

All routes live under `/api/mobile-push/v1/` with headers `X-Mealie-Instance`, `X-Mealie-Push-Key` (the phone's installation secret) and either `Authorization: Bearer …` (verified) or `X-Mealie-Group`, `X-Mealie-Household`, `X-Mealie-User` (household channel).

| Route | |
| --- | --- |
| `GET availability` | `{ version: 1, available, mode }` |
| `GET status` | enrolment of this phone |
| `PUT / PATCH / DELETE installation` | enrol, change one event or pause, revoke |
| `POST client-events` | an action confirmed by Mealie on this phone |
| `POST test` | a test notification to this phone (once a minute) |
| `GET photos/{random-id}.jpg or .png` | short-lived lock screen preview, no installation headers |
| `GET messages/{id}` | destination of a received notification |

## Develop

```sh
npm test          # node:sqlite and Miniflare D1
npm run check     # TypeScript
npm run dev       # local Worker on :8898 (apply migrations with npm run db:local first)
```
