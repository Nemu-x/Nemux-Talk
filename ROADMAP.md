# Roadmap

Status words: **done** means used with a real server, visible in the app and covered by automated tests. **Partial** means it works with the limits that are named. **Pending** means that only a person with a device can confirm it.

| Area | Status | Open |
| --- | --- | --- |
| Session, login through Nextcloud, sign-out | done | SAML, OIDC and two-factor login use the same pages of Nextcloud but have not been tried |
| Conversations and messages | partial | polls, scheduled messages and breakout rooms are only in the official clients |
| Files, pictures, voice messages | partial | no editing of pictures before sending |
| Calls, peer to peer and through the High Performance Backend | partial | confirmed between a desktop and a phone with alpha 2; recording, virtual background, phone dial-in and end-to-end encrypted calls are missing |
| Web Push | partial | confirmed on an Android phone with alpha 1 and 2, the other [devices and steps](docs/testing/webpush-device-matrix.md) are pending |
| Installation as app | partial | works on Android, iPhone is pending |
| Themes, sounds, settings | done | how they look and sound on real devices is a question for people |
| English and Russian | done | more languages, right-to-left layout has not been checked |
| App Store | pending | certificate and decision of the owner, see [Releasing](docs/releasing.md) |

## Beta 1

Alpha 2 has passed its test on a real server: update, calls with sound, hanging up, notifications with the app closed. So this version leaves the way calls and messages work as it is, and is about everyday use: [themes](docs/themes.md), [sounds](docs/sounds.md), settings, phones, clearer [notifications](docs/notifications.md), defaults of the organisation, pictures compared in CI.

Open: the [checklist](docs/testing/manual-beta1-checklist.md) and the open points of the [security review](docs/security/review-0.1.0-beta.1.md).

### App Store

Getting the certificate and publishing the app are two separate steps. Nothing is published before this list is done and the owner has agreed.

- [x] Replace the internal interface in `PushController.php` by the public `OCP\Authentication\Token\IProvider`
- [x] Push subscriptions stay bound to the session, and end after signing out and after revoking it, with the same tests as before
- [x] No SQL on the tables that Nextcloud uses for sign-in
- [x] No other private interface in the project; PHPStan and `check-repository.mjs` fail if one appears
- [ ] Go through the [rules of the App Store](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/publishing.html) point by point before publishing

## Next betas

- Results of beta 1 on real devices
- Own ringtones as files, with limits for size and length
- Several branding profiles, own pictures behind conversations, own fonts
- Hiding the official Talk in the menu, as soon as Nextcloud has a public way for that. [What works today](docs/troubleshooting.md#hiding-the-official-talk-in-the-menu)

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
