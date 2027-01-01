# Comparison with other projects

Four projects were read in source to avoid solving the same problem twice. Downloaded code was read and not run. State of the analysis: January 2027.

| Project | Commit | Licence | What it is |
| --- | --- | --- | --- |
| [nks-nextcloud-talk](https://github.com/nks-hub/nks-nextcloud-talk) ("OwnTalk") | `a9a1ff8` | GPL-3.0-or-later | native client for Talk in Flutter |
| [nks-talk-notify](https://github.com/nks-hub/nks-talk-notify) | `932df6b` | GPL-3.0-or-later | push gateway for that client |
| [Round Table](https://github.com/Mikweb2025-design/roundtable) | `430b4fd` | AGPL-3.0-or-later | Nextcloud app with its own chat, calls and PWA |
| [pwa_suite](https://github.com/manuelbernalcarvajal/pwa_suite) | `b2debcf` | AGPL-3.0 | turns all of Nextcloud into one PWA |

## Licences

Nemux Talk is AGPL-3.0-or-later. Code from Round Table can be used with its notice, and was, in one file. GPLv3 code may be combined with AGPLv3 code according to section 13, but would stay under the GPL; nothing was copied from there. See [THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md).

## Findings

### Protocol of Talk

- A `referenceId` identifies a message but does not prevent a second one. After an unclear answer Nemux Talk therefore waits for the message to appear and asks the person, instead of sending again.
- The signaling server closes a connection without `hello` after 2 seconds and keeps a lost session for 30 seconds. OwnTalk documents it, the [source](https://github.com/strukturag/nextcloud-spreed-signaling/blob/v2.2.1/hub.go) confirms it. Nemux Talk waits at most 1 second for the greeting of the server.
- Signaling messages must not be repeated blindly, and screen sharing needs the `broadcaster` field. Both were already the case.
- Typing is announced again every 10 seconds and expires after 15.

### Calls

- Round Table implements its own backend for the High Performance Backend and reads Talk's settings for it. A client of Talk does not need that: `/signaling/settings` provides the signaling server, STUN, TURN and the ticket.
- Round Table subscribes to streams with `requestoffer` and asks again when no offer arrives. Nemux Talk does the same. Round Table selects simulcast layers; Nemux Talk does not publish simulcast yet.

### Push in the background

The gateway of nks-talk-notify forwards to APNs and FCM and needs a native app. It does not help a PWA. Round Table shows the right way for a browser: the server itself sends to the push service. Details are in [the comparison of the push systems](research/roundtable-webpush.md).

### PWA and service worker

pwa_suite is an example to avoid, for an app that shares a server with others:

- its page script unregisters **all** service workers of other apps and registers one for `/`
- it answers requests for `service-worker.js`, `sw.js`, `manifest.json`, `manifest.webmanifest` and the manifests of the theming app, whoever asks
- it changes the HTML of every page to replace the manifest

Nemux Talk does the opposite. Scope and manifest end at its own path, it never lists or removes other registrations, its routes have names that are not intercepted, and it does not run on pages of other apps. Regression tests compare the state of the server and of the browser before and after installing, updating, disabling and removing it ([testing](testing.md)).

Round Table limits the worker to its path, but its manifest covers the whole server. Nemux Talk limits both.

### iPhone and iPad

- Push works only for apps on the Home Screen, from version 16.4. The first-run hint says so instead of offering a button that cannot work.
- Older versions open the page that was added and not `start_url`. Every address of Nemux Talk therefore works as a start page.
- Safari ends a subscription after pushes that show nothing. Silent pushes are not sent to Apple.

### App Store

All three Nextcloud apps show the same pattern: a folder with the app id, checked against `info.xsd`, signed with `occ integrity:sign-app`, packed as `tar.gz`. pwa_suite writes the signing key to a file in its release job; the workflow of Nemux Talk removes it in the same step and runs only after an approval.

## Decisions that did not change

No Flutter, no native app, no second chat system. Nemux Talk stays a web client for the data of Talk.
