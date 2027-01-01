# Security review of 0.1.0-beta.1

Compared with the published 0.1.0-alpha.2. Done by the AI agent that also wrote the code (Claude Code, claude-opus-5-6), with the automated tests named below. **No person has read the code line by line, and nobody outside of the project has reviewed it.**

Release approved by the owner: yes, 2027-01-02

The owner has approved the release and accepted the risks below, on the condition that the points under [Conditions](#conditions-of-the-owner) are met. **This is not an independent line by line audit of the code, and none has been done.**

## What changed, and what proves it

| Mechanism | Change | Files | Tests |
| --- | --- | --- | --- |
| Page | A small script stands in the page and sets the colours before the app is loaded. It is a fixed file of the app, gets the nonce of Nextcloud, and the Content Security Policy is as strict as before. Its data are in an escaped attribute: colours, the default theme, one switch. From the browser it takes the name of a theme only, and only one that is in the file. The configuration also has the main colour of Nextcloud now, which is public anyway | `PageController.php`, `Themes.php`, `main.php`, `boot.js`, `themes.json`, `packages/auth/src/index.ts` | `admin.test.ts`: nonce, no other script in the page, nothing unsafe in the policy. `boot.test.ts`: hostile data in the browser. `app.spec.ts`: right colours without the app |
| Branding | One more field, a list of up to eight colours. Themes are names from a fixed list. Exports have version 2, and version 1 is still accepted. Stored values are checked again when they are read | `Branding.php`, `Admin.php`, `admin.php`, `admin.js`, `ru.json` | `admin.test.ts`: invalid colours, unknown themes and fields, other versions are refused, and nothing changes. The routes and their checks are the ones of alpha 2 |
| Service worker | A button "Mark as read", **off at first**. It sends one request of Talk from the worker, with the session of the browser and the header that Nextcloud wants against cross-site requests. The notification, the subscription and the session have to belong to the same person, and the button has to be still switched on. The room comes from a checked token | `sw.ts`, `payload.ts`, `storage.ts` | `push.spec.ts`, `push.test.ts`, `talk.test.ts` |
| Service worker | Closes notifications of Nemux Talk for calls that are over, and asks its own windows whether they ring already | `sw.ts`, `payload.ts` | `push.spec.ts`: also the isolation from workers and notifications of others |
| Storage | The worker knows the path of the app icon. Themes and sounds stay in the browser, and are checked when they are read | `storage.ts` | `push.test.ts`, `settings.test.ts` |
| Versions | Number of the version only | `info.xml`, `.env.example` | `check-release.mjs` |

Not changed: call engine, signaling, sign-in, CSRF protection, registration of devices, encryption and delivery of pushes, rights of administrators, database. No new dependency and no new server.

Sounds are calculated by own code, and there is no file of anybody else. Nobody can upload a sound or a theme.

## Found in this review

| Problem | Result |
| --- | --- |
| "Mark as read" would have worked with the session of somebody else who had signed in to the same browser in the meantime | The worker compares the person first |
| A notification that somebody had left behind could have marked the same conversation for the next person who uses notifications in this browser | Each notification remembers whom it is for |
| For up to a minute after an update, PHP could mix old and new files and show an error page. It was so with every version, and came up with the changed template | The pages no longer depend on both being equally new, also the one for administrators. The update test does not reload PHP and opens them all through this minute |
| The update test gave the app back to everybody, and so could not see whether a limit to groups survives | Corrected, and the limit is checked |
| Invalid values that somebody stores with the command line went to the page. The app in the browser refused them, and everything was escaped | The server uses the default instead |
| Exported brandings of alpha 2 would have been refused | Version 1 is accepted, with a test |

## What remains

The points of the [review of alpha 2](review-0.1.0-alpha.2.md#what-remains) are the same, and so are the decisions of the owner there. In addition:

- **"Mark as read" works on a locked screen** for people who have switched it on, if the system shows buttons there. Somebody who holds the phone can then mark a conversation as read without seeing more than the notification. It marks the whole conversation, also messages that came after the notification.
- **The official Talk stays in the menu of Nextcloud.** There is no public way to hide it. [What works instead](../troubleshooting.md#hiding-the-official-talk-in-the-menu).
- Not tested: iPhone, MariaDB, SAML, OpenID Connect and two-factor login.

## Conditions of the owner

| Condition | Result |
| --- | --- |
| "Mark as read" is optional and off at first. Sign-in, protection against cross-site requests and the account are checked, and nobody can mark a conversation of somebody else | Done, see above. Without the header the server answers 412, signed out 401, and 404 to people who are not in the conversation |
| The script for the theme does not weaken the policy, and colours cannot bring in CSS or code | Done. Colours are `#rrggbb` or they are refused, by the form, by the import, when they are read, and again in the browser |
| Brandings of version 1 and 2, settings that stay, broken files | Done. The update test imports a file that alpha 2 itself has exported. A broken file changes nothing |
| Update from the published alpha 2, also with old files in the cache of PHP, without restarting everything | Done, no restart at all. [One setting](../installation.md#update) of PHP needs a reload of PHP alone |
| The tests of calls, sound, High Performance Backend, TURN, push and the official Talk stay | None was removed |
| Results with everything that was not tested | [Results](../testing/results-0.1.0-beta.1.md) |
