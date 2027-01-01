<p align="center"><img src="apps/web/public/icons/icon-192.png" alt="" width="96"></p>

# Nemux Talk

A modern, privacy-first, self-hosted PWA messenger powered by Nextcloud Talk.

Nemux Talk is a different client for the Talk app that already runs on your server. It uses the same accounts, conversations, files, permissions, calls and High Performance Backend. Nothing is migrated, and the official web, desktop and mobile clients keep working next to it.

> **Beta.** Messages, calls with sound and notifications work on a real server, on desktop and phone. iPhone, other logins and some clients have not been tried. Keep the official Talk next to it. [What is tested, and what is not](docs/compatibility.md).

<p align="center">
  <img src="docs/images/desktop.png" alt="A group conversation on a desktop, in the light theme" height="380">
  <img src="docs/images/phone.png" alt="The same conversation on a phone, in the dark theme" height="380">
</p>

## What it does

- Chats: replies, edits, reactions, mentions, threads, pinned messages, forwarding, search, typing and read status, voice messages
- Files from the device or from Nextcloud, with previews and upload progress
- Audio and video calls and screen sharing, peer to peer or through the High Performance Backend, with ringtones and a page for incoming calls
- Notifications for messages and calls while the app is closed, encrypted for your browser and sent by your own server
- Installs on phones and desktops; English and Russian
- Ten [themes](docs/themes.md) with any accent colour, density and text size; six [sound profiles](docs/sounds.md)
- Own name, icon, colours and texts, switches for features, and a page with the state of the server for administrators. All of it is free
- No telemetry, no extra service, no account anywhere else

## Requirements

Nextcloud 33 or 34 with its version of Talk, PHP 8.2 or newer, HTTPS. For notifications the server must reach the push services of the browsers.

## Installation

Download `nemux_talk.tar.gz` from the [releases](https://github.com/Nemu-x/Nemux-Talk/releases), then:

```sh
tar -xzf nemux_talk.tar.gz -C /path/to/nextcloud/custom_apps
php occ app:enable nemux_talk
```

Open **Nemux Talk** in the app menu and install it from the menu of your browser. On iPhone and iPad: Share, then "Add to Home Screen".

[Installation, updates and rollback](docs/installation.md) · [Troubleshooting](docs/troubleshooting.md) · [Notifications](docs/admin/notifications.md), [branding](docs/admin/branding.md) and [diagnostics](docs/admin/diagnostics.md) for administrators · [Reverse proxy and container](docs/deployment.md)

## It stays in its own corner

The service worker is limited to the path of Nemux Talk. The app does not change pages, routes, caches, service workers, push subscriptions or tables of other apps. [Tests](docs/testing.md) compare them before and after installing, updating and removing Nemux Talk.

## Documentation

[Architecture](docs/architecture.md) · [What to expect from notifications](docs/notifications.md) · [Web Push](docs/architecture/webpush.md) · [Security model](docs/security-model.md) · [Compatibility](docs/compatibility.md) · [Comparison with other projects](docs/competitive-analysis.md) · [Testing](docs/testing.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md)

## Use of AI

Most of the code, tests and documentation is written by an AI agent (Claude Code) on behalf of the maintainer, who decides about the direction and the releases. Commits name the agent and the model in an `Assisted-by` line. Automated tests are the only check that every change gets; what people have tried by hand is written down in [Compatibility](docs/compatibility.md), and nothing else is claimed.

## Licence

[AGPL-3.0-or-later](LICENSE). Adapted and bundled work is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Nemux Talk is an independent project. It is not affiliated with or endorsed by Nextcloud GmbH. Nextcloud is a registered trademark of Nextcloud GmbH.
