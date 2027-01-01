# Roadmap

Status words: **done** means used with a real server, visible in the app and covered by automated tests. **Partial** means it works with the limits that are named. **Pending** means that only a person with a device can confirm it.

| Area | Status | Open |
| --- | --- | --- |
| Session, login through Nextcloud, sign-out | done | SAML, OIDC and two-factor login use the same pages of Nextcloud but have not been tried |
| Conversations and messages | partial | polls, scheduled messages and breakout rooms are only in the official clients |
| Files, pictures, voice messages | partial | no editing of pictures before sending |
| Calls, peer to peer and through the High Performance Backend | partial | recording, virtual background, phone dial-in and end-to-end encrypted calls are missing |
| Web Push | partial | [real devices](docs/testing/webpush-device-matrix.md) pending |
| Installation as app | pending | needs the same devices |
| English and Russian | done | more languages, right-to-left layout has not been checked |
| App Store | pending | certificate and decision of the owner, see [Releasing](docs/releasing.md) |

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
