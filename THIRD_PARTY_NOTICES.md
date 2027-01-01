# Third-party notices

Nemux Talk is licensed under AGPL-3.0-or-later. It contains or was informed by the following work.

## Code that was adapted

**Round Table**, <https://github.com/Mikweb2025-design/roundtable>, commit `430b4fd5b2c2dad9e68e273f0f682f10329592fe`, AGPL-3.0-or-later, Copyright Round Table contributors.

`apps/nextcloud-app/lib/Push/Crypto.php` is adapted from the message encryption, key handling and signature conversion in `lib/Service/PushService.php`. Changes: split into a class of its own, validation of foreign keys, length limit, error handling, naming.

The list of push service hosts in `apps/nextcloud-app/lib/Push/PushConfig.php` started from the one in the same file.

## Colours and sounds

The theme Nord uses colours of the [Nord palette](https://github.com/nordtheme/nord), MIT, Copyright (c) 2016-present Sven Greb. Some of them are changed for a better contrast.

All sounds were written for Nemux Talk and are calculated by its own code. There are no recordings or samples of others. See [docs/sounds.md](docs/sounds.md).

## Packages in the web bundle

Their licence texts are part of every release, in `web/LICENSES.txt` of the app archive.

| Package | Licence |
| --- | --- |
| [Vue](https://github.com/vuejs/core), [Vue Router](https://github.com/vuejs/router), [Pinia](https://github.com/vuejs/pinia) | MIT |
| [Lucide](https://github.com/lucide-icons/lucide) | ISC |
| [markdown-it](https://github.com/markdown-it/markdown-it) and its dependencies | MIT, BSD-2-Clause, Python-2.0 |

## Protocols and projects that were studied

No code was copied from these. See [docs/competitive-analysis.md](docs/competitive-analysis.md).

- [Nextcloud Talk](https://github.com/nextcloud/spreed), [Notifications](https://github.com/nextcloud/notifications) and [Server](https://github.com/nextcloud/server), AGPL-3.0-or-later
- [nextcloud-spreed-signaling](https://github.com/strukturag/nextcloud-spreed-signaling), AGPL-3.0
- [nks-nextcloud-talk](https://github.com/nks-hub/nks-nextcloud-talk) and [nks-talk-notify](https://github.com/nks-hub/nks-talk-notify), GPL-3.0-or-later
- [pwa_suite](https://github.com/manuelbernalcarvajal/pwa_suite), AGPL-3.0

Nextcloud is a registered trademark of Nextcloud GmbH. Nemux Talk is an independent project and not affiliated with or endorsed by Nextcloud GmbH.
