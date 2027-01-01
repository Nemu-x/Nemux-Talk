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

Unpack first, then change the folders and run `occ upgrade` directly afterwards. Between these two steps Nextcloud asks for an upgrade instead of showing pages, so they belong together.

**Nextcloud on the machine itself**

```sh
cd /path/to/nextcloud
mkdir /tmp/nemux_new && tar -xzf /path/to/nemux_talk.tar.gz -C /tmp/nemux_new
chown -R www-data: /tmp/nemux_new
mv custom_apps/nemux_talk /tmp/nemux_talk.old \
  && mv /tmp/nemux_new/nemux_talk custom_apps/ \
  && sudo -u www-data php occ upgrade
```

**Official container**, here with the name `nextcloud`

```sh
docker cp nemux_talk.tar.gz nextcloud:/tmp/
docker exec nextcloud sh -c 'mkdir /tmp/nemux_new \
  && tar -xzf /tmp/nemux_talk.tar.gz -C /tmp/nemux_new \
  && chown -R www-data: /tmp/nemux_new \
  && mv custom_apps/nemux_talk /tmp/nemux_talk.old \
  && mv /tmp/nemux_new/nemux_talk custom_apps/'
docker exec -u www-data nextcloud php occ upgrade
docker cp nextcloud:/tmp/nemux_talk.old ./nemux_talk.old   # the container forgets /tmp
```

**Nothing has to be restarted.** PHP looks for changed files by itself, with the usual settings within a minute, and until then some people still get the old version. CI opens the pages all through this minute.

Only if PHP never looks (`opcache.validate_timestamps=0`), or to have the new version at once, reload PHP alone. Nextcloud, the database, the High Performance Backend and TURN go on running, and nobody is interrupted:

| | |
| --- | --- |
| PHP-FPM | `systemctl reload php8.4-fpm`, with your version |
| Apache with mod_php | `systemctl reload apache2` |
| Official container | `docker exec nextcloud apache2ctl graceful` |
| Official container with FPM | `docker exec nextcloud sh -c 'kill -USR2 1'` |

Then look at it: `occ status` must say `needsDbUpgrade: false` and `maintenance: false`.

The old folder must not stay in `custom_apps`, not even with another name. There is no command that updates only this app from a file: `occ app:update` works for apps from the App Store.

Open windows show "An update is ready" and change when the person agrees. Notifications keep working.

### To beta 1

From alpha 1 or alpha 2, with the steps above. Nothing else to do: no change of the database since alpha 2, and subscriptions, server key, branding, groups, switches and the settings of each person stay. CI updates both published alphas and compares them.

A theme, a volume and a soft ringtone that somebody has chosen in alpha 2 are taken over. The default sounds are new.

### From alpha 1

The update adds one table for the [numbers of the delivery](admin/diagnostics.md), `oc_nemux_push_stats`, and changes no other. Subscriptions, server key, name, colour and icon stay. The uploaded logo of alpha 1 becomes the app icon; a separate logo for the inside of the app is optional.

`occ upgrade` also runs the updates of other apps that wait for it.

## Rollback

Nextcloud refuses an app with a lower version than the installed one. Remove the new version first:

```sh
sudo -u www-data php occ app:remove nemux_talk
tar -xzf /path/to/old/nemux_talk.tar.gz -C custom_apps
chown -R www-data: custom_apps/nemux_talk
sudo -u www-data php occ app:enable nemux_talk
```

If old pages stay, [reload PHP](#update). This deletes the push subscriptions. Every device registers again when Nemux Talk is opened there. The branding stays; older versions ignore the fields that they do not know, and use their own default for a theme that they do not have. Conversations and files are not affected, they belong to Talk.

To keep the subscriptions as well, restore the tables `oc_nemux_push_subs`, `oc_nemux_push_queue`, `oc_nemux_push_calls`, the rows of `nemux_talk` in `oc_appconfig`, and the old folder from the backup instead of removing the app.

## Remove

```sh
sudo -u www-data php occ nemux_talk:purge        # optional: also deletes the branding
sudo -u www-data php occ app:remove nemux_talk
```

The tables `oc_nemux_push_*` stay, empty. Nothing of other apps is changed.

## Updating Nextcloud

Each release names the versions of Nextcloud that it supports. Nextcloud disables apps that do not fit. If that happens, install the matching release and enable it again; devices then register again when they are opened.
