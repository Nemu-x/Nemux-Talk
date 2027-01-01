# Security model

Nemux Talk runs in the browser with the session of Nextcloud. It can do what the person can do, and nothing more. Nextcloud and Talk decide about every request.

Push notifications have their [own threat model](security/webpush-threat-model.md).

## What is protected

The session, messages and files, the address book, camera and microphone, and the data of other apps on the same server.

## Limits

- **Messages are not end-to-end encrypted.** They are stored on your server, the same as with the official clients. Calls are encrypted on the way; the High Performance Backend forwards the media and could read it.
- **Same origin.** Any app on the same Nextcloud address can reach the same session. A hole in another app is also one for Nemux Talk, and the other way round.
- **Administrators** of the server can read what is stored there.
- A device that is already under the control of somebody else is not protected.

## Sign-in

Nextcloud shows its own login page, with whatever is set up there. Nemux Talk never sees a password and stores no token. The cookie is `HttpOnly`. Every request carries the CSRF token of Nextcloud.

- The worker, the manifest and the icons never start a session. Browsers may load them without cookies, and a new session in the answer could replace the real one.
- Session over: the next request answers `401`, and the login page opens.
- Signing out: push subscription, drafts and settings of this person are deleted from the browser, then Nextcloud ends the session.
- Another person signs in to the same browser: nothing of the first one is used, and the push subscription is removed.

[Login Flow v2](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/LoginFlow/index.html) was considered for a Nextcloud on another address. It returns an app password, which a web page would have to keep where scripts can read it, and Nextcloud does not allow requests from other addresses to its API. The ways around that are a proxy that holds passwords, or weaker settings on the server. Neither is acceptable, so this mode does not exist.

## Threats and answers

| Threat | Answer |
| --- | --- |
| Script in a message, name or file | Text is shown by Vue as text. Formatting becomes a tree of known elements, never HTML. Links are limited to `https`, `http`, `mailto` and `tel`. Content Security Policy forbids foreign scripts |
| Forged request from another site | CSRF token and same-site cookies of Nextcloud |
| Request to an internal address through the server | No proxy and no fetching of addresses. The only outgoing requests are pushes to [allowed hosts](security/webpush-threat-model.md) |
| Interference with other apps | Worker, caches, routes and tables are limited to Nemux Talk. CI checks that |
| Malicious branding, also in an imported file | Only administrators. Text, colours, names of bundled themes, `https` links, and PNG pictures that are decoded and drawn again, with limits for bytes and pixels before decoding. Unknown fields are refused. No scripts, no CSS, no SVG |
| Secrets in a report for support | Reports are put together from a fixed list of numbers and states. Addresses and tokens in messages of errors are removed |
| Camera or microphone without asking | Used only after joining a call. Accepting a call starts without camera, unless the person has chosen otherwise. Both are released when the call ends, for every reason |
| Data left on the device | Messages and files are not stored. Drafts and settings are deleted when signing out |
| Manipulated dependency or build | Exact versions with checksums, install scripts off, actions pinned by commit, provenance for every release |
| Secrets in the repository | Secret scanning of GitHub, and gitleaks over the whole history in CI |

## Privacy

No telemetry, no fonts or scripts from other servers. A test checks that the page loads nothing from elsewhere. With notifications switched on, the push service of the browser learns that an encrypted message of a certain size arrives for a device, and when.

## Reporting

[SECURITY.md](../SECURITY.md)
