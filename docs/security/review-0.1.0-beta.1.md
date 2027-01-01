# Security review of 0.1.0-beta.1

Compared with the published 0.1.0-alpha.2. Done by the AI agent that also wrote the code (Claude Code, claude-opus-5-6), with the automated tests named below. **No person has read the code line by line, and nobody outside of the project has reviewed it.**

Release approved by the owner: not yet

## What changed, and what proves it

| Mechanism | Change | Files | Tests |
| --- | --- | --- | --- |
| Page | A small script stands in the page and sets the colours before the app is loaded. It is a fixed file of the signed app, gets the nonce of Nextcloud, and the Content Security Policy is as strict as before. Its data are in an escaped attribute: colours, the default theme, one switch. The configuration also has the main colour of Nextcloud now, which is public anyway | `PageController.php`, `main.php`, `boot.js`, `themes.json`, `packages/auth/src/index.ts` | `admin.test.ts`: nonce, no other script in the page. `app.spec.ts`: right colours without the app |
| Branding | One more field, a list of up to eight colours. Themes are names from a fixed list. Exports have version 2, and version 1 is still accepted | `Branding.php`, `Admin.php`, `admin.php`, `admin.js`, `ru.json` | `admin.test.ts`: invalid colours, unknown themes and fields, other versions are refused, and nothing changes. The routes and their checks are the ones of alpha 2 |
| Service worker | The new button "Mark as read" sends one request of Talk from the worker, with the session of the browser. The worker asks first whether the same person is still signed in. The room comes from a checked token | `sw.ts`, `payload.ts` | `push.spec.ts`, `push.test.ts` |
| Service worker | Closes notifications of Nemux Talk for calls that are over, and asks its own windows whether they ring already | `sw.ts`, `payload.ts` | `push.spec.ts`: also the isolation from workers and notifications of others |
| Storage | The worker knows the path of the app icon. Themes and sounds stay in the browser, and are checked when they are read | `storage.ts` | `push.test.ts`, `settings.test.ts` |
| Versions | Number of the version only | `info.xml`, `.env.example` | `check-release.mjs` |

Not changed: call engine, signaling, sign-in, CSRF protection, registration of devices, encryption and delivery of pushes, rights of administrators, database. No new dependency and no new server.

Sounds are calculated by own code, and there is no file of anybody else. Nobody can upload a sound or a theme.

## Found in this review

| Problem | Result |
| --- | --- |
| "Mark as read" would have worked with the session of somebody else who had signed in to the same browser in the meantime | The worker compares the person first |
| For up to a minute after an update, PHP could mix old and new files and show an error page. It was so with every version, and came up with the changed template | The page works with the old controller, and the instructions say to reload PHP. The update test follows the instructions |
| The update test gave the app back to everybody, and so could not see whether a limit to groups survives | Corrected, and the limit is checked |
| Exported brandings of alpha 2 would have been refused | Version 1 is accepted, with a test |

## What remains

The points of the [review of alpha 2](review-0.1.0-alpha.2.md#what-remains) are the same, and so are the decisions of the owner there. In addition:

- **"Mark as read" works on a locked screen**, if the system shows buttons there. Somebody who holds the phone can mark a conversation as read without seeing more than the notification.
- **The official Talk stays in the menu of Nextcloud.** There is no public way to hide it. [What works instead](../troubleshooting.md#hiding-the-official-talk-in-the-menu).
- Not tested: iPhone, MariaDB, SAML, OpenID Connect and two-factor login.

## Decisions of the owner

| As it is | Instead |
| --- | --- |
| A button "Mark as read" in notifications, also on the locked screen | No button |
| A fixed script in the page, so that no wrong colours flash up | No script, and a flash at the start |
