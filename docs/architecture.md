# Architecture

Nemux Talk is a client. Conversations, messages, files and permissions stay in Nextcloud, and every rule is enforced there.

```mermaid
flowchart LR
    subgraph Browser
        UI[Vue app] --> API[talk-api]
        UI --> CALL[call-engine]
        CALL --> SIG[signaling]
        SW[Service worker]
    end
    API -->|OCS, WebDAV, session cookie| NC[Nextcloud and Talk]
    SIG -->|WebSocket| HPB[High Performance Backend]
    SIG -->|without HPB: OCS| NC
    CALL <-->|WebRTC| PEER[other people, or the HPB]
    NC --- APP[nemux_talk app]
    APP -->|encrypted| PUSH[Push service of the browser]
    PUSH --> SW
```

## Parts

| Folder | Content |
| --- | --- |
| `apps/web` | User interface: views, components, stores, translations, service worker |
| `apps/nextcloud-app` | The app `nemux_talk`: serves the client, [branding](admin/branding.md), [diagnostics](admin/diagnostics.md), Web Push |
| `packages/auth` | Configuration, CSRF token, addresses for login and logout |
| `packages/talk-api` | The only place that knows endpoints. Checks what comes back, repeats reads, follows `Retry-After` |
| `packages/signaling` | One interface for both kinds of signaling |
| `packages/call-engine` | Peer connections, devices, screen sharing, reconnection |
| `packages/notifications` | Subscription, messages from the server, storage of the worker |
| `deploy` | Container and examples for reverse proxies |

Packages do not import from `apps`, and only `talk-api` and `auth` build addresses of Nextcloud.

## Two ways to run

- **As an app of Nextcloud.** PHP creates the page and passes the configuration in an attribute. Includes Web Push. This is the recommended way.
- **As static files** at a path of the same address, from the container for example. The configuration is `config.json`. Without the Nextcloud app there are no notifications while Nemux Talk is closed.

Both need the same origin as Nextcloud, because the session cookie is the login.

## Messages

The list of conversations is loaded once and then only what has changed. The open conversation uses Talk's long polling. With a High Performance Backend, its events start a refresh, so there is less asking.

Sending gives every message a `referenceId`. The same id comes back with the message, which replaces the waiting one. If the connection breaks while sending, the result is unknown. The message is then marked and the person decides; nothing is sent again automatically, because that could create a duplicate.

Nothing of this is stored on the device, except unsent text and settings.

## Calls

`signaling` offers joining, offers, answers and candidates. Behind it is either the High Performance Backend with one upstream and one connection per visible person, or the internal signaling of Talk with a connection to everybody. The engine does not know which one it is. [States and hanging up](architecture/call-lifecycle.md), [the way of the sound](architecture/audio-pipeline.md). Flags, data channel messages and the order of steps follow the official client, so both can be in the same call.

## Notifications

[Web Push](architecture/webpush.md)

## Decisions

| Decision | Reason |
| --- | --- |
| Own client instead of a theme for Talk | Changing the page of Talk breaks with every update |
| Same origin | No stored passwords or tokens, login methods of Nextcloud work, no proxy for foreign servers |
| Own push subscriptions | The Notifications app keeps one per session. Sharing it would switch off the one of Nextcloud |
| Tones from Web Audio instead of files | No licences to keep, nothing to load, volume and repetition under control |
| One service worker, limited to one path | Other apps have their own workers on the same server |
| Nothing cached but build files | Messages on a lost device are worse than an empty offline page |
