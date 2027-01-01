# Test results of 0.1.0-beta.1

All of this ran in GitHub Actions on temporary servers. The workflow [Release](https://github.com/Nemu-x/Nemux-Talk/actions/workflows/release.yml) repeats every check for the tag and publishes nothing if one fails, so its run for `v0.1.0-beta.1` is the record for this version. The pictures of the interface are in its artifacts `screenshots-…`.

| Area | Where |
| --- | --- |
| Nextcloud 34.0.7 with Talk 24.0.11, Nextcloud 33.0.12 with Talk 23.0.16 | integration, lifecycle, calls |
| PostgreSQL 17, MySQL 8.0; Apache, PHP-FPM with Nginx; Nextcloud in a folder; the container | integration, lifecycle, E2E |
| Updates from the published alpha 1 and alpha 2, without reloading PHP; removal, return to the old version | lifecycle |
| Calls with sound and picture: direct, through TURN only, with the High Performance Backend | calls |
| The official web client of Talk in a call with Nemux Talk, and on its own before and after | calls, official Talk |
| Chromium, Firefox, WebKit, and sizes of an Android phone and an iPhone | E2E |

## Skipped on purpose

| Test | Skipped in | Why |
| --- | --- | --- |
| Contrast of every theme | all but Chromium and Android | The colours are the same everywhere |
| Theme of the organisation, export and import in the browser | all but Chromium, and in the container | One browser is enough. The container has no settings for administrators |
| The page that Nextcloud makes for a person | container | It is a fixed file there |
| Restart of the signaling and the media server | calls without the High Performance Backend | There is none to restart |
| Web Push of Nextcloud's own notifications | Nextcloud 33 | It came with Nextcloud 34 |
| Number and volume of sounds | Firefox | The machine has no sound card, and Firefox plays nothing without one |

## Not tested

- **No physical device has run beta 1.** Alpha 2 was used on a real server with a High Performance Backend and TURN, on desktop and phone. That does not prove anything for beta 1.
- iPhone and iPad. WebKit in the size of an iPhone is not Safari on iOS, and says nothing about notifications there.
- Pushes through the real push services of Google, Mozilla, Apple and Microsoft. A receiver of our own stands in for them.
- Locked screens, battery saving, Bluetooth headsets, change between Wi-Fi and mobile network in a call.
- The Android, iOS and desktop apps of Talk in a call with Nemux Talk.
- MariaDB, SQLite, Oracle, SAML, OpenID Connect, two-factor login.
- Whether the sounds are pleasant. Programs only check that they are not clipped, too long or too loud.
- No independent person has audited the code.

What people with devices should try: [checklist](manual-beta1-checklist.md).
