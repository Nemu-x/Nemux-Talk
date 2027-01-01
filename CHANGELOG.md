# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), the versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0-alpha.1] - 2027-01-01

First public version, for trying it out. No physical device has been tested yet, see the [device matrix](https://github.com/Nemu-x/Nemux-Talk/blob/main/docs/testing/webpush-device-matrix.md) and [compatibility](https://github.com/Nemu-x/Nemux-Talk/blob/main/docs/compatibility.md).

### Added

- Progressive web app for the conversations, files and calls of Nextcloud Talk
- Nextcloud app `nemux_talk` that serves the client, its branding and its push notifications
- Own Web Push delivery for messages, incoming calls and missed calls, next to the one of Nextcloud
- Audio and video calls through peer connections or the High Performance Backend
- English and Russian translations
- Container image and examples for reverse proxies, for using the client without the Nextcloud app. Push notifications need the app
