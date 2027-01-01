<p align="center"><img src="apps/web/public/icons/icon-192.png" alt="" width="96"></p>

# Nemux Talk for NextCloud

A modern, privacy-first, self-hosted PWA messenger powered by Nextcloud Talk.

Nemux Talk is a different client for the Talk app that already runs on your server. It uses the same accounts, conversations, files, permissions, calls and High Performance Backend. Nothing is migrated, and the official web, desktop and mobile clients keep working next to it.

> **Alpha.** Use it to try it out, not as your only client. [What is tested, and what is not](docs/compatibility.md).

<p align="center">
  <img src="docs/images/desktop.png" alt="A group conversation on a desktop, in the light theme" height="380">
  <img src="docs/images/phone.png" alt="The same conversation on a phone, in the dark theme" height="380">
</p>

## What it does

- Chats: replies, edits, reactions, mentions, threads, pinned messages, forwarding, search, typing and read status, voice messages
- Files from the device or from Nextcloud, with previews and upload progress
- Audio and video calls and screen sharing, peer to peer or through the High Performance Backend
- Notifications for messages and calls while the app is closed, encrypted for your browser and sent by your own server
- Installs on phones and desktops; light, dark and AMOLED themes; English and Russian
- No telemetry, no extra service, no account anywhere else

## Requirements

Nextcloud 34, Talk 24, PHP 8.2 or newer, HTTPS. For notifications the server must reach the push services of the browsers.

## Installation

Download `nemux_talk.tar.gz` from the [releases](https://github.com/Nemu-x/Nemux-Talk/releases), then:

```sh
tar -xzf nemux_talk.tar.gz -C /path/to/nextcloud/custom_apps
php occ app:enable nemux_talk
```

Open **Nemux Talk** in the app menu and install it from the menu of your browser. On iPhone and iPad: Share, then "Add to Home Screen".

[Installation, updates and rollback](docs/installation.md) · [Notifications for administrators](docs/admin/notifications.md) · [Reverse proxy and container](docs/deployment.md)

## It stays in its own corner

The service worker is limited to the path of Nemux Talk. The app does not change pages, routes, caches, service workers, push subscriptions or tables of other apps. [Tests](docs/testing.md) compare them before and after installing, updating and removing Nemux Talk.

## Documentation

[Architecture](docs/architecture.md) · [Web Push](docs/architecture/webpush.md) · [Security model](docs/security-model.md) · [Compatibility](docs/compatibility.md) · [Comparison with other projects](docs/competitive-analysis.md) · [Testing](docs/testing.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md)

## Licence

[AGPL-3.0-or-later](LICENSE). Adapted and bundled work is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Nemux Talk is an independent project. It is not affiliated with or endorsed by Nextcloud GmbH. Nextcloud is a registered trademark of Nextcloud GmbH.
