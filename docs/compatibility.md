# Compatibility

What has been verified, and by what. "CI" means the automated tests in [Testing](testing.md), which run on every change.

## Server

| Component | Version | Verified |
| --- | --- | --- |
| Nextcloud 34 | 34.0.7 with Talk 24.0.11 | CI, everything below |
| Nextcloud 33 | 33.0.12 with Talk 23.0.16 | CI with PostgreSQL: installation, removal, API, notifications, browser, calls direct and with the High Performance Backend. By hand: not tested. Nextcloud's own notifications have no Web Push there |
| Notifications | 7.0.1 | CI, both kinds of push next to each other |
| PHP | 8.2 to 8.5 | Version of the official container with Apache and `mod_php`, and with Nginx and PHP-FPM: CI. 8.2 and 8.5: syntax |
| PostgreSQL | 17 | CI |
| MySQL | 8.0 | CI: integration, installation, update from alpha 2, removal. By hand with 8.0.42 |
| MariaDB, SQLite | | not tested |
| High Performance Backend | 2.2.1 with Janus | CI |
| TURN | coturn 4.19.2, UDP | CI. TURN over TLS: not tested |
| Nextcloud in a folder, without short addresses | `/cloud` | CI |
| Other versions of Nextcloud | | not supported, the app cannot be installed there |

**Limited to a group on Nextcloud 33:** members are notified only about messages and calls of other members. Nextcloud 33 does not load an app in the requests of people who may not use it, so Nemux Talk never learns of their messages. The messages themselves are there. Nextcloud 34 loads it, and everything arrives.

## Browsers

| Browser | Chats and settings | Calls | Push |
| --- | --- | --- | --- |
| Chromium | CI | CI, with generated sound and picture | CI with a stand-in for the push service |
| Firefox | CI | CI, with generated sound, also together with Chromium | on Android by hand |
| WebKit, the engine of Safari | CI | not tested | not tested |
| Android | CI in the size of a phone, on a desktop engine | by hand with alpha 2: incoming and outgoing, with sound in both directions | by hand with alpha 1 and 2: messages and calls, also with the app closed |
| iPhone | CI in the size of a phone, on a desktop engine | not tested | not tested |

**On physical devices** nobody has tried beta 1 yet. What to do is in the [checklist](testing/manual-beta1-checklist.md) and the [device matrix](testing/webpush-device-matrix.md).

## Tested by hand with alpha 2

Reported by the owner of the project, on the same real server as below: Nextcloud 34.0.7, Talk 24.0.11, existing High Performance Backend, STUN and TURN servers.

- Update from alpha 1, with settings and the limit to groups kept
- Calls in both directions with sound, on desktop and phone. Hanging up ends a one-to-one call for both
- Notifications for messages and calls with the app closed, and the ringtone with the app open
- The official Talk next to it

These results are the reason why this version is called a beta. Versions of browsers and systems were not written down, and iOS was not part of it.

## Tested by hand with alpha 1

On a real server, limited to a group of two people: Nextcloud 34.0.7, Talk 24.0.11, Notifications 7.0.1, PHP 8.5.14, MySQL 8.0.42, LDAP, the official Docker image with Apache, an existing High Performance Backend and TURN server. One desktop browser, and Firefox on Android as installed app.

| Worked | Did not work | State in alpha 2 |
| --- | --- | --- |
| Installation on MySQL, login with LDAP, existing conversations | | |
| Notifications in the background and with the app closed, also for calls | | |
| Calls are set up | The desktop microphone reacted, but the phone heard nothing | Several causes fixed, [not confirmed on that server](architecture/audio-pipeline.md) |
| | "This does not exist, or you have no access to it" while calling | [Fixed](architecture/call-lifecycle.md), test in CI |
| | After the phone hung up, the desktop kept waiting | [Fixed](architecture/call-lifecycle.md), test in CI |
| | No ringtone, only a small banner, no way back to Nextcloud | Added |

iOS was not tested. Alpha 2 has confirmed the first three rows of the last column on that server.

## Other clients in the same call

| Client | Chat | Call |
| --- | --- | --- |
| Nemux Talk | CI | CI |
| Talk in the browser | CI, through the same API | CI, sound in both directions, Chromium on both sides. Calls between two official clients: the same before the installation, after it and after the removal |
| Talk for Android, iOS and desktop | not tested | not tested |

## Login

Local accounts: CI. LDAP: tested by hand with alpha 1. SAML, OpenID Connect and two-factor login use the login page of Nextcloud, which Nemux Talk does not touch. They have not been tested.

## Limits of browsers and systems

- **iPhone and iPad:** push works only for an app on the Home Screen, from iOS 16.4. There is no ringing like for a phone call, no full-screen call on the lock screen and no answering without opening the app. Web apps have no access to CallKit or PushKit.
- **Android:** a call is a notification that stays, with the sound of notifications. Battery saving of some manufacturers delays pushes.
- **Everywhere:** the browser decides when a push wakes up the app. It may delay it, or group notifications.
- **Screen sharing** is not available in browsers on phones.
- **Calls in the background:** phones may stop the camera, and some also the microphone, when the app is not in front.
- **Choice of the loudspeaker** is missing in Safari and on phones.

## Used interfaces

Only interfaces that the official clients use as well, from the source of the versions above:

| Interface | Used for |
| --- | --- |
| `spreed` OCS API v1, v3 and v4 | conversations, chat, calls, signaling |
| `cloud/user`, `cloud/capabilities` | account, features |
| `core/autocomplete` | search for people |
| `files_sharing`, WebDAV, `core/preview` | files |
| `user_status` | status |
| `nemux_talk` | push subscriptions |

Features are switched on by the capabilities that the server announces. In PHP the app uses only the public `OCP` interfaces. PHPStan knows nothing else in CI, so a private one would be an error there. The events of Talk are used by name.
