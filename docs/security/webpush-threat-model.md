# Threat model of the push notifications

## What is protected

The text of messages, the knowledge of who talks with whom, the key of the server, and the server itself as a sender of requests.

## Who is trusted with what

| Party | Sees | Does not see |
| --- | --- | --- |
| Push service of the browser | time, size, address of the browser, urgency, lifetime, address of the server | title, text, conversation |
| Administrator of the server | everything in the database, as with Talk itself | – |
| Other accounts | nothing | subscriptions of others |
| Other apps on the server | the database, as every app | – |

Push messages are encrypted between server and browser. This is not end-to-end encryption between people; the server can read the messages of Talk.

## Threats and answers

| Threat | Answer |
| --- | --- |
| Somebody registers an address in the internal network, and the server sends requests there | Only HTTPS and only known push services, compared as a whole host name. No port, no credentials, no redirects. Nextcloud's HTTP client also refuses local addresses. Tested with look-alike hosts and metadata addresses. |
| Somebody registers the browser of another person | Only the browser can decrypt. The subscription is silent until a token has come back that only the browser could read. |
| Somebody tests, changes or deletes the subscription of another person | Every request is bound to the session, the row must belong to the same account. |
| A person signs out, somebody else uses the browser | Signing out on any page of Nextcloud deletes the subscription, through an HttpOnly cookie that names the device. If the session just expired, the next account takes the address over, and the client unsubscribes. The worker checks the account before it renews a subscription. |
| A lost phone | Revoking the session in the security settings of Nextcloud ends the notifications. So does a new password. |
| Text on the lock screen | Previews can be turned off per device. The server then leaves the text out instead of hiding it later. Sensitive conversations never have a text; Talk decides that. |
| A person was removed from a conversation | Talk checks membership when the text is made, for every attempt. |
| An account was switched off, or may not use the app any more | Checked for every message when it is sent. |
| The key of the server leaks | Stored encrypted, not in logs or in `occ config:list`. With the key somebody could only send messages that no browser can decrypt. `occ nemux_talk:push:rotate-keys` replaces it. |
| Flooding | Limits per account: 30 registrations in 10 minutes, 10 tests in 5 minutes, 20 devices. Five attempts per message, 20 requests at once. |
| A push service is down or slow | Sending happens after the response, with time limits. Failed hosts get a pause. |
| The same message twice | Conditional claim in the queue. The worker remembers the last 50 ids. |
| A forged push opens a dangerous address | The worker builds the address from a checked conversation token. |
| Another app replaces the worker | Cannot be prevented within one origin. The client notices at its next start and registers again. See [conflicts](../admin/notifications.md#conflicts-with-other-apps). |

Logs contain the name of the push service, the status and the type of an error. They never contain addresses, keys, tokens or texts; a test checks the log of the whole run.

## What remains

- Push services learn that a browser receives something from this server, and when.
- A session that just runs out does not end the notifications, because Nextcloud tells nobody. They end with signing out, revoking the session, a new password, or 60 days without opening the app.
- An administrator who extends `push_hosts` allows requests to that host for every account.
