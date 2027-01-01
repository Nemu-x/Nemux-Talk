# Testing

Every check runs in GitHub Actions. Each job starts its own temporary Nextcloud and throws it away afterwards; no real server is ever involved.

| Workflow | What it does |
| --- | --- |
| [CI](../.github/workflows/ci.yml) | Repository rules, translations, format, lint, types, unit tests with coverage, build, size, app archive and its content, signing with a made-up certificate, PHP syntax, App Store schema |
| [Integration](../.github/workflows/integration.yml) | The real API client and the server part against Nextcloud and Talk, and the lifecycle of the app. Each on PostgreSQL 17 and MySQL 8.0, and on Nextcloud 33 |
| [E2E](../.github/workflows/e2e.yml) | Chromium, Firefox, WebKit, phone sizes, calls, Nextcloud in a folder, the container behind Apache |
| [Security](../.github/workflows/security.yml) | CodeQL, PHPStan, gitleaks, known vulnerabilities, licences, container scan |
| [Performance](../.github/workflows/performance.yml) | 20,000 messages and 5,000 conversations in memory; a group of 200 devices next to 10,000 registered ones; a list of 300 conversations |
| [Docker](../.github/workflows/docker.yml) | Image for two platforms, started read-only and without capabilities |
| [Release](../.github/workflows/release.yml) | All of the above again, then publishing |

## Push notifications

The push service of a browser cannot be used in CI. [`push-receiver.ts`](../tests/support/push-receiver.ts) stands in for it: an HTTPS server that checks the signature and decrypts the message with the private key of the browser. In the browser tests the message then goes to the real service worker as a push event.

| Scenario | Test |
| --- | --- |
| Official API → Nemux Talk, Nemux Talk → Nemux Talk | integration, E2E |
| Nemux Talk → receiver of Nextcloud's own notifications | integration, lifecycle |
| Permission denied | E2E |
| Subscription expired, browser gone, push service down or slow, `Retry-After` | integration, E2E |
| Sign-out, revoked session, other account in the same browser | integration, E2E |
| Several devices | integration |
| Muted, mentions only, do not disturb | integration |
| Incoming, answered elsewhere, missed call; group call | integration, E2E |
| Click opens the right conversation in the existing window | E2E |
| New version of the worker, `pushsubscriptionchange` | E2E |
| New server key | integration |
| Mark as read: off at first, other account, other session, switched off later | unit, E2E |
| Mark as read: no header against cross-site requests, signed out, not in the conversation | integration |
| Calls that are over, declined in the app | E2E |
| Removal without effect on others | lifecycle |

**Not proven by this:** that a push reaches a phone with a locked screen. See the [device matrix](testing/webpush-device-matrix.md).

## Other apps stay as they are

`tests/lifecycle` starts without Nemux Talk and takes a [snapshot](../tests/support/snapshot.ts): every script and manifest that other apps serve (byte for byte), their push subscriptions, tables, settings, background jobs, all files outside of `custom_apps/nemux_talk`, and Nextcloud's own integrity check. Then it installs a published older version (alpha 2, in a job of its own alpha 1), with a branding, switches, a group, conversations, a file and a registered device, and updates to the current version. PHP is not reloaded for that: all pages have to open during the minute in which old and new files are mixed. A branding that alpha 2 has exported is imported again. After installing, updating, limiting to a group, disabling, removing and installing again, the snapshot has to be the same. The old subscription, the key, the icons and the identity of the installed app have to survive the update. Nextcloud's own push has to arrive after each step.

In the same steps, Talk itself has to send, edit and react to messages and start and end a call. Two official clients in real browsers have to hear each other before the installation, after it and after the removal, direct and with the High Performance Backend.

The browser test registers Nemux Talk next to the worker of Nextcloud's notifications. It compares the list of workers after switching notifications on, disabling and enabling the app, and signing out.

`scripts/check-repository.mjs` rejects code that lists foreign workers, asks for the scope `/`, or uses the routes that other apps use.

## Calls

Real browsers with generated pictures and beeps, real connections, a real backend. Nothing of the call itself is replaced. Sound counts as delivered when

1. packets keep arriving,
2. the **decoded** sound is loud enough. It is measured on the received track, or from the energy in the statistics of the connection on machines without a sound card,
3. the element that plays it runs and is not muted.

| Scenario | Direct | HPB | TURN only |
| --- | --- | --- | --- |
| Two people with picture, one-to-one | ✓ | ✓ | ✓ |
| Group, somebody comes later and turns the camera on during the call | ✓ | ✓ | ✓ |
| Official web client of Talk ↔ Nemux Talk, both directions | ✓ | ✓ | ✓ |
| Chromium ↔ Firefox, Firefox ↔ Firefox, sound only | ✓ | ✓ | |
| The other side hangs up: Nemux Talk, or the official client | ✓ | ✓ | ✓ |
| Muting gives silence, unmuting gives sound, another microphone | ✓ | ✓ | ✓ |
| Network away for 8 seconds | ✓ | ✓ | ✓ |
| Rings once at a time, and is silent afterwards | ✓ | ✓ | ✓ |
| Caller gives up, call is declined | ✓ | ✓ | ✓ |
| The other window is closed during a call | ✓ | ✓ | ✓ |
| The other browser is gone without a word | ✓ | ✓ | |
| Session dropped by the server before calling | ✓ | ✓ | ✓ |
| Signaling server restarts while the window is open | | ✓ | |
| Media server restarts during a call | | ✓ | |

Unit tests with made-up connections cover the decisions in between: no answer, left or only disconnected, removed by a moderator, silent streams. They prove logic, not sound.

The Android, iOS and desktop clients of Talk have not been tested against Nemux Talk. "Network away" cuts the connection of the page to the server; cutting the media between two processes on one machine is not possible there.

## Pictures

The project `visual` takes pictures of conversations, settings, themes, sounds, calls and the administration, on a desktop and a phone, in light and dark. It compares them with the ones in [`tests/visual`](../tests/visual), and a difference of more than 1.5 % of the pixels fails. Times and video are covered up.

After a wanted change, start the workflow [Maintenance](../.github/workflows/maintenance.yml), **look at** the artifact `pictures`, and commit it. All pictures of a run are also in its artifacts `screenshots-…` for two weeks.

Contrast of text and sideways scrolling are measured in every theme by `app.spec.ts`.

## On your machine

Unit tests need only Node 24: `npm ci && npm test`.

The others need Linux and Docker. The script uses the network of the host, port 80 and test passwords, so run it on a throwaway machine:

```sh
npm run build && npm run package:app
scripts/ci/nextcloud.sh up build/nemux_talk.tar.gz
npm run test:integration
npx playwright install chromium && npx playwright test --project=chromium
```
