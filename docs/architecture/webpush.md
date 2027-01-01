# Architecture of the push notifications

Why it is built this way: [comparison with Round Table and Nextcloud Notifications](../research/roundtable-webpush.md).

```mermaid
sequenceDiagram
    participant T as Talk
    participant M as Notification manager
    participant N as Nemux Talk app
    participant P as Push service of the browser
    participant W as Service worker
    T->>M: notify(person, conversation, message id)
    M->>N: the same notification that the Notifications app gets
    Note over N: the answer to the sender goes out first
    N->>T: prepare(): text, language, still a member?
    N->>P: encrypted message
    P->>W: push event, also when the app is closed
    W->>W: decrypted by the browser, shown
```

## On the server

Everything is in `apps/nextcloud-app/lib/Push`.

| Class | Task |
| --- | --- |
| `NotificationApp` | Registered with `INotificationManager::registerApp()`. Receives what Talk reports. Talk has already applied muting, "mentions only" and presence. |
| `Event` | Reference to a notification: ids and types, never text. |
| `Delivery` | Collects events during a request, sends after it. Applies "do not disturb" and the settings of the device. |
| `Sender` | Up to 20 requests at once, 5 seconds each, no redirects. Leaves a host alone for a minute after three failed connections. |
| `Store` | The three tables for subscriptions, queue and calls. |
| `Stats` | Numbers for the administrator: one row a day, without people or devices. |
| `DeliverJob` | Repeats failed deliveries, removes what has expired. |
| `Vapid`, `Crypto` | Key of the server, encryption (RFC 8291), signature (RFC 8292). |
| `PushConfig` | Settings, and the list of allowed push services. |

The text is not stored. Talk writes it when the push is sent, also for a repetition hours later. At that moment Talk checks again whether the message still exists, whether it is unread, and whether the person is still in the conversation.

### When things are sent

With PHP-FPM the response is finished first; then there are 20 seconds for sending. With `mod_php` the response is flushed and the limit is 3 seconds. What is left goes into the queue. With `push_delivery = job` nothing is sent in a web request at all.

After a failure the delivery waits 1, 5, 15 and 60 minutes, or as long as `Retry-After` says. It ends after five attempts or when the message expires: 45 seconds for a call, one day for everything else. A job takes an entry by changing its time in a conditional `UPDATE`, so two jobs never send the same one.

### Calls

1. Talk reports `call`. The push has the lifetime of 45 seconds, high urgency, and a topic that belongs to the conversation.
2. Somebody answers on another device: Talk marks the notification as processed. The other devices get `close`. Apple devices do not, because Safari ends subscriptions that receive silent pushes.
3. The call ends without this person: `missed`. Same topic, so it replaces a `call` that the phone has not received yet.

### Tables

| Table | Content | Removed |
| --- | --- | --- |
| `nemux_push_subs` | address and public keys of the browser, hash of the device cookie, session id, settings | sign-out, revoked session, new password, deleted account, 404/410, 60 days without a visit |
| `nemux_push_queue` | reference to a notification, attempts, time | delivered, expired |
| `nemux_push_calls` | who is being called in which conversation | answered, ended, 12 hours |
| `nemux_push_stats` | pushes accepted, repeated, refused and ended per day, last times | 30 days |

## Registration

```mermaid
stateDiagram-v2
    [*] --> Permission: click on "Enable"
    Permission --> Created: pushManager.subscribe()
    Created --> Registered: POST /push
    Registered --> Activated: token arrives by push, worker sends it back
    Activated --> Tested: test push arrives
```

Settings show every step for itself. "Active" means that a push has arrived, not that permission was given.

The registration is repeated at every start. This renews a subscription that the browser has dropped, one that belongs to an old server key, and the settings of the device. `pushsubscriptionchange` does the same without an open page, if the person who turned notifications on is still signed in.

## API

OCS, below `/ocs/v2.php/apps/nemux_talk/api/v1`. Session and CSRF check of Nextcloud, limited per person.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /push` | | `publicKey`, `devices` |
| `POST /push` | `endpoint`, `p256dh`, `auth`, `previews`, `calls` | `active`, `sent` |
| `POST /push/activate` | `token` | `active` |
| `POST /push/test` | `endpoint` | `id` of the push |
| `DELETE /push` | `endpoint` | |

The capability `nemux_talk.push` is `1`, or `0` when push is switched off.

## Messages to the browser

JSON with `v: 1` and a type `t`.

| `t` | Fields |
| --- | --- |
| `activation` | `token` |
| `test` | `id` |
| `message`, `mention`, `reply`, `reaction`, `reminder`, `call`, `missed`, `invitation`, `other` | `id`, `room`, `at`, `exp`, and `title`, `body` unless previews are off |
| `close` | `room` |

A notification of a call opens the conversation with `?call=1`. The page then asks the server whether the call still exists, before it rings.

Notifications of messages have the action `read`. The worker asks who is signed in, and then sends the request of Talk that marks the conversation as read. Notifications of calls carry the time when they end, and any later push closes the ones that are over. [What people see](../notifications.md).

The worker builds addresses from the checked conversation token only. A pushed address would be ignored.

## The service worker stays in its corner

- Its scope is the path of the app, for example `/index.php/apps/nemux_talk/`. If that path were the root of the server, the client would not register a worker at all.
- It never asks for the registrations of others, and deletes only caches that start with `nemux-talk-shell-`.
- The routes are called `worker.js` and `app.webmanifest`. Other PWA apps intercept the usual names for the whole server.
- It stores build files only: no answers of the API, no messages, no pictures.
- A new version waits until the person agrees, and the question does not appear during a call or while something is being sent.

CI compares workers, manifests, routes, subscriptions, tables, settings and files before and after installing, updating, disabling and removing the app. See [testing](../testing.md).
