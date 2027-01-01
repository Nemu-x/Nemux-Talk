# Installation, updates and rollback

## Requirements

- Nextcloud 34 with Talk 24 and PHP 8.2 or newer, with `gd` and `openssl`
- HTTPS
- For notifications: [access to the push services](admin/notifications.md#requirements) and background jobs with cron
- For calls with more than a few people: the High Performance Backend. For calls across networks: a TURN server. Nemux Talk uses the ones that are set up for Talk.

Replace `/path/to/nextcloud` and the user `www-data` with yours.

## Install

Download `nemux_talk.tar.gz` and `SHA256SUMS` from the [releases](https://github.com/Nemu-x/Nemux-Talk/releases).

```sh
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify nemux_talk.tar.gz --repo Nemu-x/Nemux-Talk   # optional, needs the GitHub CLI
tar -xzf nemux_talk.tar.gz -C /path/to/nextcloud/custom_apps
chown -R www-data: /path/to/nextcloud/custom_apps/nemux_talk
sudo -u www-data php /path/to/nextcloud/occ app:enable nemux_talk
```

To offer it to some groups only, add `--groups testers` to the last command. The name, colour and logo are in the administration settings under "Nemux Talk".

## Update

Keep the old archive for a rollback, and make a backup of the database like before every update.

```sh
cd /path/to/nextcloud/custom_apps
mv nemux_talk /tmp/nemux_talk.old
tar -xzf /path/to/nemux_talk.tar.gz
chown -R www-data: nemux_talk
sudo -u www-data php ../occ upgrade
```

Open windows show "An update is ready" and change when the person agrees. Notifications keep working.

`occ upgrade` also runs the updates of other apps that wait for it.

## Rollback

Nextcloud refuses an app with a lower version than the installed one. Remove the new version first:

```sh
sudo -u www-data php occ app:remove nemux_talk
tar -xzf /path/to/old/nemux_talk.tar.gz -C custom_apps
chown -R www-data: custom_apps/nemux_talk
sudo -u www-data php occ app:enable nemux_talk
```

This deletes the push subscriptions. Every device registers again when Nemux Talk is opened there. Conversations and files are not affected, they belong to Talk.

## Remove

```sh
sudo -u www-data php occ nemux_talk:purge        # optional: also deletes the branding
sudo -u www-data php occ app:remove nemux_talk
```

The tables `oc_nemux_push_*` stay, empty. Nothing of other apps is changed.

## Updating Nextcloud

Each release names the versions of Nextcloud that it supports. Nextcloud disables apps that do not fit. If that happens, install the matching release and enable it again; devices then register again when they are opened.
