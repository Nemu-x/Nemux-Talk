# Testing

Every check runs in GitHub Actions. Each job starts its own temporary Nextcloud and throws it away afterwards; no real server is ever involved.

| Workflow | What it does |
| --- | --- |
| [CI](../.github/workflows/ci.yml) | Repository rules, translations, format, lint, types, unit tests with coverage, build, size, app archive, signing with a made-up certificate, PHP syntax, App Store schema |
| [Integration](../.github/workflows/integration.yml) | The real API client and the server part against Nextcloud and Talk, and the lifecycle of the app |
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
| Removal without effect on others | lifecycle |

**Not proven by this:** that a push reaches a phone with a locked screen. See the [device matrix](testing/webpush-device-matrix.md).

## Other apps stay as they are

`tests/lifecycle` starts without Nemux Talk and takes a [snapshot](../tests/support/snapshot.ts): every script and manifest that other apps serve (byte for byte), their push subscriptions, tables, settings, background jobs, all files outside of `custom_apps/nemux_talk`, and Nextcloud's own integrity check. After installing, updating, removing and installing again, the snapshot has to be the same. Nextcloud's own push has to arrive after each step.

The browser test registers Nemux Talk next to the worker of Nextcloud's notifications. It compares the list of workers after switching notifications on, disabling and enabling the app, and signing out.

`scripts/check-repository.mjs` rejects code that lists foreign workers, asks for the scope `/`, or uses the routes that other apps use.

## Calls

Chromium sends a generated picture and sound. A call counts as connected when packets and frames keep arriving, not when the connection says so. The same tests run with direct connections, with the High Performance Backend and Janus, and with `iceTransportPolicy: relay` through coturn. One of them has the official web client of Talk on the other side.

The Android, iOS and desktop clients of Talk have not been tested against Nemux Talk.

## Pictures

Every E2E run keeps pictures of the interface for two weeks: open the run, then the artifacts `screenshots-…`. They are for people to look at and are not compared automatically.

## On your machine

Unit tests need only Node 24: `npm ci && npm test`.

The others need Linux and Docker. The script uses the network of the host, port 80 and test passwords, so run it on a throwaway machine:

```sh
npm run build && npm run package:app
scripts/ci/nextcloud.sh up build/nemux_talk.tar.gz
npm run test:integration
npx playwright install chromium && npx playwright test --project=chromium
```
