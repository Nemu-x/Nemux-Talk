# Review of alpha 2 by a person

The code was written with an AI agent and checked by machines. These are the places where a mistake would hurt, in the order of importance. Nothing is ticked until a person has read it.

## Authorization

- [ ] [`AdminController.php`](../../apps/nextcloud-app/lib/Controller/AdminController.php): no route has `NoAdminRequired`, `NoCSRFRequired` or `PublicPage`. Test: `tests/integration/admin.test.ts`
- [ ] The test push goes only to devices of the administrator who asks
- [ ] [`PushController.php`](../../apps/nextcloud-app/lib/Controller/PushController.php): the number of the session now comes from the public `OCP\Authentication\Token\IProvider`. Revoking a session still ends its notifications
- [ ] [`PwaController.php`](../../apps/nextcloud-app/lib/Controller/PwaController.php): the public files hold nothing but the branding

## Uploads and import

- [ ] [`Branding.php`](../../apps/nextcloud-app/lib/Service/Branding.php): size and type are checked before decoding, only new drawings are stored, file names do not come from the request
- [ ] An import checks everything before it changes something
- [ ] Texts of the branding are shown as text, in PHP (`p()`) and in Vue

## Database

- [ ] [`Version000100Date20270102000000.php`](../../apps/nextcloud-app/lib/Migration/Version000100Date20270102000000.php) adds one table and changes none
- [ ] [`Stats.php`](../../apps/nextcloud-app/lib/Push/Stats.php): one `UPDATE` per group of pushes is acceptable on your server

## Calls

- [ ] [`engine.ts`](../../packages/call-engine/src/engine.ts): nothing ends a call for others except "End for everyone"
- [ ] Camera and microphone are released on every way out (`cleanup`)
- [ ] The automatic repair of a silent connection is limited to three attempts

## Notifications

- [ ] The type of the message and the payload have not changed, so workers of alpha 1 understand it
- [ ] The worker has the same path, scope and caches as before

## Isolation

- [ ] `tests/lifecycle` compares what you care about on your server
- [ ] No new route, table or script outside of `nemux_talk`

## Dependencies

- [ ] No new dependency in `package.json` and none in PHP since alpha 1

## Private data

- [ ] Reports of the [diagnostics](../admin/diagnostics.md) from your own server, before you post one
- [ ] No names, domains or addresses of your organisation in the repository
