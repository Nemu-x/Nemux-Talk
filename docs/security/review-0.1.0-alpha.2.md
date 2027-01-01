# Security review of 0.1.0-alpha.2

Compared with the published 0.1.0-alpha.1. Done by the AI agent that also wrote the code (Claude Code, claude-opus-5-6), with the automated tests named below. **No person has read the code line by line, and nobody outside of the project has reviewed it.**

Release approved by the owner: yes, 2027-01-01, as a public alpha for a test group, if all checks pass. The owner has seen the summary of the changes and the decisions below. This is an approval of the release, not a review of the code by a person.

## What changed, and what proves it

| Mechanism | Change | Files | Tests |
| --- | --- | --- | --- |
| Rights of administrators | New routes for the state, test push, features, images, export and import. None has an attribute that opens it, so Nextcloud asks for an administrator and the CSRF token | `AdminController.php`, `Admin.php`, `admin.php`, `admin.js` | `admin.test.ts`: every route as stranger, user, administrator of a group, and without token; refused requests change nothing |
| Push bound to account and session | The number of the session comes from the public `IProvider` instead of an internal class. The account comes only from the session, never from the request | `PushController.php` | `push.test.ts`: forged account, no session, no CSRF protection, token and device of somebody else, sign-out, revoked session |
| Who gets a push | Test push of the administrator goes to the own devices only. Account, permission for the app and membership are checked when a message is sent. Text can be switched off for the whole server | `AdminController.php`, `Delivery.php`, `DeliverJob.php`, `Store.php`, `Stats.php`, `Features.php` | `push.test.ts`, `admin.test.ts`: disabled account, people who have left a conversation, no text. `lifecycle.test.ts`: person who has left the group |
| Uploads and import | Pictures: size and type are read before decoding, only newly drawn PNGs are stored, names do not come from the request. Import: everything is checked before the first change | `Branding.php`, `PwaController.php` | `admin.test.ts`: wrong types, huge pictures, unknown fields, links without `https` |
| Page | Camera and microphone are allowed for the own address only. The configuration holds branding and switches, no secrets | `PageController.php`, `packages/auth/src/index.ts` | `admin.test.ts`, E2E |
| Report | Fixed list of versions, numbers and times | `Diagnostics.php` | `admin.test.ts`: no endpoint, key or name |
| Database | One new table, without people. Nothing existing is changed | `Version000100Date20270102000000.php`, `RemoveData.php`, `Purge.php` | `lifecycle.test.ts` on PostgreSQL and MySQL: every column of the subscriptions and every setting is the same after the update |
| Service worker | No change of the worker. The address behind a notification of a call got `?call=1`, still made only from a checked token | `payload.ts` | `push.test.ts`, `push.spec.ts`: other workers stay, scope stays |
| Requests of the client | Leaving a call is also finished when the page closes. A dropped session is made again, for the signed-in account only | `http.ts`, `external.ts`, `internal.ts`, `types.ts` | `signaling.test.ts`, `recovery.spec.ts` |
| Versions | Nextcloud 33 is allowed as well | `info.xml`, `.env.example` (number of the version) | PHPStan against the public API of 33 and 34, integration, lifecycle and E2E on both |

Talk itself: no file, route, table, setting, worker or subscription of another app differs after installing, updating, limiting, disabling and removing ([how](../testing.md#other-apps-stay-as-they-are)). Two official clients can call each other before, with and after Nemux Talk.

Private interfaces: none. `check-repository.mjs` and PHPStan fail if one appears. No new dependency since alpha 1.

## Found in this review

| Problem | Result |
| --- | --- |
| The app could be installed on Nextcloud 34 only, although 33 was wanted | Fixed, with tests on 33 |
| On 33 the name of a sent file got a date. No security problem, found by the same tests | Fixed. A file that exists already is never overwritten |
| No test for administrators of a group, disabled accounts, people who leave the allowed group, a push registration from another website, and a forged account | The code was right. Tests added |
| The release packed the archive again without comparing it with the tested one, and nobody looked into it | The release compares byte for byte, checks the content and searches for secrets, and tests the published file again |
| On Nextcloud 33, members of the allowed group get no push about messages of people outside of it | A limit of Nextcloud 33, written down. Nextcloud 34 is not affected |
| Going back to alpha 1 was described but not tested | Test added |
| The threat model still named the internal class | Corrected |

## What remains

- **A session that just runs out** does not end the notifications. They end with signing out, revoking, a new password or after 60 days. The same as in alpha 1.
- **The address of a push subscription is a secret of the browser.** Somebody who knew it could register it for the own account. That would stop the notifications of its owner until the next start of the app. It would not show any message.
- **The switches for calls and sharing are only for Nemux Talk.** They are no permission. Who may call is decided in Talk.
- **Same origin:** another app with a hole on the same Nextcloud can also reach Nemux Talk, and the other way round.
- Not tested: real devices, a real push service, MariaDB, SAML, OpenID Connect and two-factor login.

## Decisions of the owner

These are choices, not mistakes. The owner has decided to release alpha 2 with the first column.

| As it is | Instead |
| --- | --- |
| Pushes hold the text of the message, encrypted for the browser. Each person, or the administrator for all, can switch it off | Off at the start |
| Notifications go on for up to 60 days after a session has run out | A shorter time, which also hits people who open the app seldom |
| Members of the allowed group are notified about messages of people outside of it | Only within the group, which would hide messages that exist in Talk |
