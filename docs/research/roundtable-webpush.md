# Web Push: Round Table and Nextcloud Notifications compared

This is the research behind [the push architecture](../architecture/webpush.md). Everything was read in the source at the versions below.

| Source | Version |
| --- | --- |
| [Round Table](https://github.com/Mikweb2025-design/roundtable) | commit [`430b4fd5b2c2dad9e68e273f0f682f10329592fe`](https://github.com/Mikweb2025-design/roundtable/tree/430b4fd5b2c2dad9e68e273f0f682f10329592fe), AGPL-3.0-or-later |
| [Nextcloud Notifications](https://github.com/nextcloud/notifications/tree/v34.0.7) | 7.0.1, as shipped with Nextcloud 34.0.7, AGPL-3.0-or-later |
| [Nextcloud Talk](https://github.com/nextcloud/spreed/tree/v24.0.11) | 24.0.11, AGPL-3.0-or-later |

Round Table was reported to deliver notifications to a closed app on Android and to connect calls through an existing High Performance Backend on Nextcloud 34.0.7 with Talk 24.0.11. That was a manual test of Round Table, not of Nemux Talk.

## Result

Nemux Talk delivers pushes itself. It receives the events of Talk through a public interface of the server, as the Notifications app does, and leaves that app untouched.

The reason is one line of behaviour: the Notifications app keeps **one subscription per user and session**. `WebPushController::saveSubscription` deletes the row of the same session before it inserts the new one. Nemux Talk runs in the same browser session as the Nextcloud web interface. Registering there would silently end the notifications of the web interface, and opening the web interface would end ours.

## Comparison

| | Notifications 7.0.1, web push v2 | Round Table | Nemux Talk |
| --- | --- | --- | --- |
| Source of events | `INotificationManager`, all apps | own chat and calls | `INotificationManager`, only Talk |
| Subscriptions per browser session | 1, replaced by the next one | own table | own table, next to the one of Notifications |
| Needs administrator settings | `webpush_enabled` and `webpush_browsers_enabled` | no | no |
| VAPID key | app config | app config, sensitive | app config, sensitive |
| Encryption | library, aes128gcm | own code, aes128gcm | adapted from Round Table |
| Proof that pushes arrive | activation token by push | none | activation token by push, and a test push |
| Allowed endpoints | any public HTTPS host | list of browser push services | the same list, extendable by the administrator |
| Sending | during the request | after the response, one by one | after the response, in parallel, with a time limit |
| After a failure | waits after 429, no repetition | none | queue with backoff, `Retry-After`, 5 attempts |
| 404 and 410 | deletes | deletes, also after 401 and 403 | deletes, also after 401 and 403 |
| `pushsubscriptionchange` | no | no | renews, for the same person only |
| Lifetime of a call push | general setting | 60 seconds | 45 seconds, and a topic that lets the missed call replace it |
| Signing out | session based | cookie that names the device | cookie, and the session id |
| Another person in the same browser | separate sessions | detected by the page | endpoint moves to the new owner, page unsubscribes |
| Hidden text | server side for sensitive conversations | – | the same, and a switch per device |

## Files that were studied

**Round Table**: [`lib/Service/PushService.php`](https://github.com/Mikweb2025-design/roundtable/blob/430b4fd5b2c2dad9e68e273f0f682f10329592fe/lib/Service/PushService.php) (keys, encryption, sending), [`js/roundtable-worker.js`](https://github.com/Mikweb2025-design/roundtable/blob/430b4fd5b2c2dad9e68e273f0f682f10329592fe/js/roundtable-worker.js) (push, click, question to the open page), [`lib/Notification/Notifier.php`](https://github.com/Mikweb2025-design/roundtable/blob/430b4fd5b2c2dad9e68e273f0f682f10329592fe/lib/Notification/Notifier.php), [`appinfo/routes.php`](https://github.com/Mikweb2025-design/roundtable/blob/430b4fd5b2c2dad9e68e273f0f682f10329592fe/appinfo/routes.php) (`/api/push`, worker, manifest), and its tests in [`tests/push_test.mjs`](https://github.com/Mikweb2025-design/roundtable/blob/430b4fd5b2c2dad9e68e273f0f682f10329592fe/tests/push_test.mjs).

**Notifications**: [`lib/Controller/WebPushController.php`](https://github.com/nextcloud/notifications/blob/v34.0.7/lib/Controller/WebPushController.php) (registration, activation), [`lib/Push.php`](https://github.com/nextcloud/notifications/blob/v34.0.7/lib/Push.php) (selection of devices, "do not disturb", sending).

**Talk**: [`lib/Notification/Listener.php`](https://github.com/nextcloud/spreed/blob/v24.0.11/lib/Notification/Listener.php) and [`lib/Notification/Notifier.php`](https://github.com/nextcloud/spreed/blob/v24.0.11/lib/Notification/Notifier.php) (who is notified, and the text), [`docs/events.md`](https://github.com/nextcloud/spreed/blob/v24.0.11/docs/events.md) (end of a call).

## What was taken over

Code: the encryption, the VAPID signature and the key handling, in `apps/nextcloud-app/lib/Push/Crypto.php`, with the copyright notice. The first version of the host list. See [THIRD_PARTY_NOTICES](../../THIRD_PARTY_NOTICES.md).

Ideas, written anew: sending after `fastcgi_finish_request`, the device cookie, asking the open page through a `MessageChannel` whether the conversation is being read, a content security policy for the worker's own response.

Not taken over: the interface, pictures, game elements, the chat system, and a manifest whose scope is the whole server.

## What was rejected

- **Notifications web push v2 as it is**: replaces the subscription of the web interface, and is switched off by default.
- **A second session for Nemux Talk**, which would get its own subscription there: needs a second login or an app password in the browser, and breaks the single sign-on.
- **Polling for new messages on the server**: work grows with the number of people instead of the number of messages.
- **ntfy, UnifiedPush or a gateway**: another service to run or to trust.

## Limits that stay

- The browser's push service (Google, Mozilla, Apple or Microsoft) transports every message. It sees the time, the size and the address, but not the content.
- Apple requires an installed app on iPhone and iPad and shows every push. There is no CallKit for web apps, so a call is a notification and not a ringing screen.
- Somebody who turns on the web push of Nextcloud **and** of Nemux Talk in the same browser gets two notifications.
