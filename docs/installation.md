# Installation, updates and rollback

## Requirements

- Nextcloud 34 with Talk 24, or Nextcloud 33 with Talk 23, and PHP 8.2 or newer, with `gd` and `openssl`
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

To offer it to some groups only, add `--groups testers` to the last command. Members of the group are also notified about messages of people outside of it, but [not on Nextcloud 33](compatibility.md#server). [Name, colours and logo](admin/branding.md) and the [state of the server](admin/diagnostics.md) are in the administration settings under "Nemux Talk".

## Update

Do not disable the app for the update: that deletes the push subscriptions. Keep the old archive for a rollback, and make a backup of the database like before every update.

```sh
cd /path/to/nextcloud/custom_apps
mv nemux_talk /tmp/nemux_talk.old
tar -xzf /path/to/nemux_talk.tar.gz
chown -R www-data: nemux_talk
sudo -u www-data php ../occ upgrade
```

Open windows show "An update is ready" and change when the person agrees. Notifications keep working.

### From alpha 1 to alpha 2

Nothing to do besides the steps above. The update adds one table for the [numbers of the delivery](admin/diagnostics.md), `oc_nemux_push_stats`, and changes no other. Subscriptions, server key, name, colour and icon stay. The uploaded logo of alpha 1 becomes the app icon; a separate logo for the inside of the app is optional.

`occ upgrade` also runs the updates of other apps that wait for it.

## Rollback

Nextcloud refuses an app with a lower version than the installed one. Remove the new version first:

```sh
sudo -u www-data php occ app:remove nemux_talk
tar -xzf /path/to/old/nemux_talk.tar.gz -C custom_apps
chown -R www-data: custom_apps/nemux_talk
sudo -u www-data php occ app:enable nemux_talk
```

This deletes the push subscriptions. Every device registers again when Nemux Talk is opened there. The branding stays; alpha 1 ignores the fields that it does not know. Conversations and files are not affected, they belong to Talk.

To keep the subscriptions as well, restore the tables `oc_nemux_push_subs`, `oc_nemux_push_queue`, `oc_nemux_push_calls`, the rows of `nemux_talk` in `oc_appconfig`, and the old folder from the backup instead of removing the app.

## Remove

```sh
sudo -u www-data php occ nemux_talk:purge        # optional: also deletes the branding
sudo -u www-data php occ app:remove nemux_talk
```

The tables `oc_nemux_push_*` stay, empty. Nothing of other apps is changed.

## Updating Nextcloud

Each release names the versions of Nextcloud that it supports. Nextcloud disables apps that do not fit. If that happens, install the matching release and enable it again; devices then register again when they are opened.
