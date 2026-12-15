# Household push notifications

Members of a Mealie household get a notification when another member adds a shopping item, a recipe, a meal and so on from Mealie Mobile. Each phone chooses which events it receives in **Settings → Notifications**.

## Flow

1. After a write that Mealie confirmed, the app turns it into a client event (`src/lib/push/activity.ts`) and queues it locally for 15 minutes (`outbox.ts`).
2. The app sends it to the push relay (`client.ts`), which finds the other enrolled phones of the household and sends a localized alert through the Expo push service.
3. Tapping the notification asks the relay for its destination, then opens it in the app after authentication.

The relay lives in [`push-relay/`](../../push-relay/README.md): one code base that runs as a Cloudflare Worker (D1, Cron Trigger) or as a Docker container (Node 24, SQLite).

## Lock screen previews

New installations subscribe to recipe creation and to additions and removals of shopping items, shopping lists and planned meals. Local meal and weekly planning reminders start enabled and require OS permission. Item and list edits (including checking off an item), categories, tags and labels never trigger a push. Account announcements use the separate Mealie account setting.

The relay advertises support with `previews` on availability. A compatible app sends single-line display labels (actor, subject, shopping list, up to 64 characters each) alongside the event and destination. Recipe imports may require a read to resolve the title. Deletes use the previous title and date after Mealie confirms success. Verified mode uses the authenticated Mealie profile for the actor. In household-channel mode the sender supplies that label.

These names can appear on the lock screen and travel through the HTTPS relay, Expo and the OS push service. The relay removes the preview when Expo accepts a message or the job is discarded. The notification data contains opaque IDs. A tap still needs an authenticated destination lookup. Older apps or relays can omit details.

## Photos

A relay with the photo migration advertises `photos: true` when it has an HTTPS origin. The phone renders one 256 × 256 JPEG with the author's portrait over the recipe or catalogue image, or the available image alone. A planned meal uses its linked recipe. A shopping item uses an exact food or tool match. Adding a recipe's ingredients uses the recipe photo. An unavailable image falls back to the remaining picture or text. No original media URL, local recipe ID for image lookup, or media credential is included in the picture. The outbox persists text only.

Anyone with the unguessable HTTPS image link can read the thumbnail for up to two hours. The relay shares one copy across recipients of that event, blocks expired downloads and prunes expired records hourly. Keep photo paths out of reverse proxy logs. Expo and the OS push service get the link via `richContent.image`. Android displays it directly. The iOS `MealieNotificationService` extension attaches it to the alert. Users can hide lock screen previews in system settings.

The separate scheduled meal reminders use a device cache and never upload their photos. Android reads the cached thumbnail through the Expo presentation delegate, and iOS schedules a local attachment. The weekly planning reminder has no specific meal.

For a release, prebuild both native apps. The iOS distribution profile script includes the notification extension. Test the signed builds on two phones with a local-only household, including a notification received while the app is closed, a tap after the image expires and a meal reminder while offline.

## Android builds

The maintainer configures the Firebase Android client once per build environment. Set the EAS project file variable `GOOGLE_SERVICES_JSON` to the client file for the Android package. For local builds set the same variable to a file path or use `~/.config/mealie-mobile/google-services.json`. Keep the separate FCM V1 service account in EAS credentials. Neither file belongs in Git.

The Android prebuild checks the client configuration. Run `:app:processReleaseGoogleServices :app:processReleaseResources` and compare the generated `google_app_id` and `gcm_defaultSenderId` to the Firebase client before distribution. A JS update cannot add missing native resources. Verify delivery on a physical Android device with the rebuilt app.

## Relay address

- Build default: `MEALIE_PUSH_RELAY_URL` (`app.config.js`), `https://push-mealie.pgnrd.fr` when unset.
- Users can enter another relay in Notifications → Notification relay (`src/lib/push/relay.ts`, `PushRelayField`). The value is saved on the phone. Changing it first revokes this phone's installation on the previous relay, then starts a new push session, which enrolls again with the saved event choices.
- Relay connections require HTTPS. A previously saved HTTP relay stays selected with requests blocked until replaced. A build without a relay cannot use an HTTP Mealie server as a fallback push endpoint.
- An HTTP-only Mealie server stays usable on the phone's network. The phone reads its household directly from Mealie and sends events to the HTTPS relay. The relay receives the instance address as metadata and never connects to it over HTTP, including for private DNS names. HTTPS on the push connection does not encrypt the separate phone-to-Mealie connection.

## Verified and household-channel modes

The app asks `availability` first. A relay that can read the Mealie instance answers `mode: "verified"` and the app sends its session token. In `open` mode (LAN, VPN, auth proxy), the phone reads its own authenticated `/api/households/self`. It validates the group, household and current member, then hashes the relay URL, group, household, preferences UUID and sorted member IDs with a versioned prefix. Two UUIDv8 parts carry this shared capability in the existing group and household headers. The relay still receives the instance URL and user ID. The session token, preferences UUID and member list stay between the app and Mealie.

One session can reuse this result for 30 seconds. Each status refresh derives it again. A roster change moves the phones to a new channel as they refresh. Missing or inconsistent household data blocks enrolment and publishing. Old clients and new clients cannot exchange open events. Update all phones before enforcing the new format on the relay.

## Moving the public relay

1. Install an app build with household-channel support on the household's phones first: with an older build, an instance the new relay cannot reach shows notifications as unavailable.
2. Deploy the Worker with its production config and D1 database, and attach the relay hostname to it as a custom domain (this replaces the previous DNS record).
3. Phones keep their installation secret. The new relay knows no device, so on its next foreground each phone sees no installation and enrolls again automatically, keeping its saved choices (a phone where notifications were paused stays paused).
4. Stop the previous relay once phones have enrolled again.
