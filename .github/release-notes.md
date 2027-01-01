
## Install, update, go back

Needs Nextcloud 33 or 34 with Talk. Replace `/path/to/nextcloud` and `www-data` with yours. In the official container, put `docker exec -u www-data <container>` in front of `php occ` instead of `sudo`.

**Check the download**

```sh
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify nemux_talk.tar.gz --repo Nemu-x/Nemux-Talk   # optional
```

**New installation**, here for the group `testers` only

```sh
tar -xzf nemux_talk.tar.gz -C /path/to/nextcloud/custom_apps
chown -R www-data: /path/to/nextcloud/custom_apps/nemux_talk
cd /path/to/nextcloud && sudo -u www-data php occ app:enable nemux_talk --groups testers
```

**Update** from an older version. Make a backup of the database first, and keep the old folder. Settings, branding, groups and notifications stay. Do not disable the app for it, because that deletes the push subscriptions.

```sh
cd /path/to/nextcloud
mkdir /tmp/nemux_new && tar -xzf /path/to/nemux_talk.tar.gz -C /tmp/nemux_new
chown -R www-data: /tmp/nemux_new
mv custom_apps/nemux_talk /tmp/nemux_talk.old && mv /tmp/nemux_new/nemux_talk custom_apps/ && sudo -u www-data php occ upgrade
```

Nothing has to be restarted. PHP notices the new files within a minute. Only with `opcache.validate_timestamps=0` it needs a reload: `systemctl reload php8.4-fpm`, with your version.

[The same for the official container](https://github.com/Nemu-x/Nemux-Talk/blob/TAG/docs/installation.md#update)

**Go back.** Nextcloud refuses an older version over a newer one, so the app is removed first. Push subscriptions are deleted with it, and every device registers again when Nemux Talk is opened there. Conversations and files belong to Talk and are not touched. The groups have to be given again.

```sh
cd /path/to/nextcloud
sudo -u www-data php occ app:remove nemux_talk
mv /tmp/nemux_talk.old custom_apps/nemux_talk
sudo -u www-data php occ app:enable nemux_talk --groups testers
```

[All details](https://github.com/Nemu-x/Nemux-Talk/blob/TAG/docs/installation.md) · [Security review](https://github.com/Nemu-x/Nemux-Talk/blob/TAG/docs/security/review-VERSION.md) · [What was tested, and what was not](https://github.com/Nemu-x/Nemux-Talk/blob/TAG/docs/testing/results-VERSION.md) · [What to try on real devices](https://github.com/Nemu-x/Nemux-Talk/blob/TAG/docs/testing/manual-beta1-checklist.md)
