# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), the versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0-alpha.2] - 2027-01-01

Calls are the topic of this version, after the first test on a real server. Nobody has tried it on physical devices yet, see the [checklist](https://github.com/Nemu-x/Nemux-Talk/blob/main/docs/testing/manual-alpha2-checklist.md).

### Fixed

- A one-to-one call ends when the other person hangs up, closes the window, or is gone without a word. Before, this side kept waiting
- "This does not exist, or you have no access to it" while calling, when the server had dropped the session of the window. It is made again
- Several reasons for a call that is connected but mute on one side: an own stream that fails is noticed and sent again, a silent connection is repaired, and access to the TURN server is renewed before every call. [Details, and what is not proven](https://github.com/Nemu-x/Nemux-Talk/blob/main/docs/architecture/audio-pipeline.md)
- "Connected" is shown only when the own sound gets through as well
- Camera and microphone are released whenever a call ends
- A sent file keeps its name on servers without attachment folders for each conversation

### Added

- Page for incoming calls on phones, dialog on desktops, screen for calling somebody and for the end of a call
- Ringtones, ringback and other sounds with volume and switches, made by the browser
- In a call: list of people, view with the active speaker, quality of the connection
- Settings for sounds, for the state of microphone and camera when joining, and a test of the loudspeaker
- Diagnostics for everybody, and a report without private data
- Administration page: state of the server and of the notifications, check of the connections, switches for features
- Branding: short name, separate logo and icon, start colour, default or fixed theme, welcome text, footer, legal notice, preview, reset, export and import
- Ways back to Nextcloud and to the official Talk, with a question during a call
- Russian translation of the administration page
- Nextcloud 33 with Talk 23
- CI on MySQL 8.0, update from the published alpha 1, calls between Chromium and Firefox, and measurement of the received sound

### Changed

- The app uses only the public interfaces of Nextcloud
- A tap on a notification of a call asks the server first, and nothing rings for a call that is over
- The uploaded logo of alpha 1 is now the app icon
- New table `nemux_push_stats` with numbers per day, without people or devices

## [0.1.0-alpha.1] - 2027-01-01

First public version, for trying it out. No physical device has been tested yet, see the [device matrix](https://github.com/Nemu-x/Nemux-Talk/blob/main/docs/testing/webpush-device-matrix.md) and [compatibility](https://github.com/Nemu-x/Nemux-Talk/blob/main/docs/compatibility.md).

### Added

- Progressive web app for the conversations, files and calls of Nextcloud Talk
- Nextcloud app `nemux_talk` that serves the client, its branding and its push notifications
- Own Web Push delivery for messages, incoming calls and missed calls, next to the one of Nextcloud
- Audio and video calls through peer connections or the High Performance Backend
- English and Russian translations
- Container image and examples for reverse proxies, for using the client without the Nextcloud app. Push notifications need the app
