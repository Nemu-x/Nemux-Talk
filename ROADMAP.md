# Roadmap

Status words: **done** means used with a real server, visible in the app and covered by automated tests. **Partial** means it works with the limits that are named. **Pending** means that only a person with a device can confirm it.

| Area | Status | Open |
| --- | --- | --- |
| Session, login through Nextcloud, sign-out | done | SAML, OIDC and two-factor login use the same pages of Nextcloud but have not been tried |
| Conversations and messages | partial | polls, scheduled messages and breakout rooms are only in the official clients |
| Files, pictures, voice messages | partial | no editing of pictures before sending |
| Calls, peer to peer and through the High Performance Backend | partial | sound between a desktop and a phone has to be confirmed on real devices; recording, virtual background, phone dial-in and end-to-end encrypted calls are missing |
| Web Push | partial | messages and calls arrived in Firefox on Android with alpha 1, the other [devices and steps](docs/testing/webpush-device-matrix.md) are pending |
| Installation as app | pending | needs the same devices |
| English and Russian | done | more languages, right-to-left layout has not been checked |
| App Store | pending | certificate and decision of the owner, see [Releasing](docs/releasing.md) |

## Alpha 2

Done: calls end with the other person, states of a call, sounds, page for incoming calls, settings and diagnostics, administration page, switches, [branding](docs/admin/branding.md) with import and export, MySQL in CI, update from alpha 1 in CI.

Open: confirmation on real devices, see the [checklist](docs/testing/manual-alpha2-checklist.md), and the open points of the [security review](docs/security/review-0.1.0-alpha.2.md).

### App Store

Getting the certificate and publishing the app are two separate steps. Nothing is published before this list is done and the owner has agreed.

- [x] Replace the internal interface in `PushController.php` by the public `OCP\Authentication\Token\IProvider`
- [x] Push subscriptions stay bound to the session, and end after signing out and after revoking it, with the same tests as before
- [x] No SQL on the tables that Nextcloud uses for sign-in
- [x] No other private interface in the project; PHPStan and `check-repository.mjs` fail if one appears
- [ ] Go through the [rules of the App Store](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/publishing.html) point by point before publishing

## Alpha 3

Planned for alpha 2, but not built, because calls and notifications came first:

- Own ringtones as files, with limits for size and length
- Several branding profiles, pictures behind conversations, own fonts
- A choice of the microphone and loudspeaker inside of the call (today: in the settings, also during a call)
- Results of alpha 2 on real devices

## Before 1.0.0

1. Results for every row of the device matrix, for messages and calls
2. Calls between Nemux Talk and the official Android, iOS and desktop clients
3. Login with SAML, OIDC and two factors
4. An accessibility check with screen readers
5. An independent look at the security of the server part
6. Support for the Nextcloud release that is current at that time

## Later

- Polls and scheduled messages
- Virtual background
- Separate mode for a Nextcloud on another address with Login Flow v2. [Why it is not there yet](docs/security-model.md#sign-in)

## Not planned

Changes to the official Talk app, an own message store, native apps, notifications through a third party, telemetry.
