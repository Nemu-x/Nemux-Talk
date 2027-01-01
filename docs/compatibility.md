# Compatibility

What has been verified, and by what. "CI" means the automated tests in [Testing](testing.md), which run on every change.

## Server

| Component | Version | Verified |
| --- | --- | --- |
| Nextcloud | 34.0.7 | CI |
| Talk | 24.0.11 | CI |
| Notifications | 7.0.1 | CI, both kinds of push next to each other |
| PHP | 8.2 to 8.5 | Version of the official container with Apache and `mod_php`, and with Nginx and PHP-FPM: CI. 8.2 and 8.5: syntax |
| PostgreSQL | 17 | CI. MySQL, MariaDB and SQLite: not tested |
| High Performance Backend | 2.2.1 with Janus | CI |
| TURN | coturn 4.19.2, UDP | CI. TURN over TLS: not tested |
| Nextcloud in a folder, without short addresses | `/cloud` | CI |
| Other versions of Nextcloud | | not supported, the app cannot be installed there |

## Browsers

| Browser | Chats and settings | Calls | Push |
| --- | --- | --- | --- |
| Chromium | CI | CI, with generated sound and picture | CI with a stand-in for the push service |
| Firefox | CI | not tested | not tested |
| WebKit, the engine of Safari | CI | not tested | not tested |
| Android | CI in the size of a phone, on a desktop engine | not tested | by hand, background notifications |
| iPhone | CI in the size of a phone, on a desktop engine | not tested | not tested |

**On physical devices**, only background notifications on Android have been tested, by hand. They arrive. [This list](testing/webpush-device-matrix.md) says what is still to check.

## Other clients in the same call

| Client | Chat | Call |
| --- | --- | --- |
| Nemux Talk | CI | CI |
| Talk in the browser | CI, through the same API | CI, Chromium on both sides |
| Talk for Android, iOS and desktop | not tested | not tested |

## Login

Local accounts: CI. LDAP: tested by hand with Nextcloud 34 and Talk 24. SAML, OpenID Connect and two-factor login use the login page of Nextcloud, which Nemux Talk does not touch. They have not been tested.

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

Features are switched on by the capabilities that the server announces. In PHP the app uses the public `OCP` interfaces. There is one exception: the number of the current session is read from Nextcloud's internal token provider, so that a revoked session loses its notifications. Without it the app still works, and the subscription ends with the next failed delivery or after 60 days.
