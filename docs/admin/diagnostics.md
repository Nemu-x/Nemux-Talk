# Diagnostics

## For administrators

Administration settings → Nemux Talk. Only administrators can open it, and every change needs the CSRF token.

| Section | Shows |
| --- | --- |
| Overview | Versions of Nemux Talk, Nextcloud, Talk and PHP; the kind of database; Talk enabled, PHP extensions, tables, cron |
| Connections | Internal signaling or High Performance Backend, whether the backend answers, and whether **this browser** gets an address from the STUN and the TURN server |
| Notifications | Devices, people, deliveries of the last 7 days, queue, last success, last problem, last run of the background job |
| Features | [Switches](#switches) |
| Branding | [Branding](branding.md) |

"Copy the report" copies versions, numbers and times. Names, addresses, push endpoints and secrets are not part of it. Passwords of TURN and the shared secret of the signaling server are never shown; set them up in the settings of Talk, which Nemux Talk reads and never changes.

### What the values mean

| Value | If it is not as expected |
| --- | --- |
| Background jobs run through cron: problem | Failed pushes are repeated late or never. Set up cron |
| Waiting for too long is not 0 | The background job does not run |
| Last accepted push is old, last problem is new | The server cannot reach the push services. See [hosts](notifications.md#requirements) |
| Devices without confirmation grows | Pushes are accepted but do not arrive, often because of a firewall on the side of the devices |
| High Performance Backend: problem | Look at the same server in the settings of Talk |
| TURN server: problem | Calls between networks fail. Check the port from outside. The result is about the network of this browser only |

"Accepted" means that the push service took the message. Whether a phone showed it, nobody tells the server.

### Switches

Calls, video, screen sharing, voice messages, push, text in pushes, sounds, own themes. They are for Nemux Talk only. Who may call is decided by the permissions of Talk, and another client can still do everything that these allow. Two of them work on the server: without "text of messages in notifications" no name and no text leaves it, whatever a device asks for, and without push nothing is sent.

Open windows take over a change when they are loaded again.

## For everybody

Settings → Diagnostics creates a report about this browser: version, permissions, kind of signaling, number of STUN and TURN servers, state of the push subscription, and during a call the state of the microphone, of every connection, the received and sent bytes, and the energy of the received sound.

With it, a missing sound can be narrowed down:

| Report | Meaning |
| --- | --- |
| local audio track `muted` or `ended` | The system or another program holds the microphone |
| `send` connection is not `connected` | Nobody can hear this side: TURN, firewall, or the backend |
| sent bytes do not grow | The microphone delivers nothing |
| received bytes grow, energy stays 0 | The other side sends silence |
| energy grows, but nothing can be heard | Output device, volume, or a blocked start of the sound |

The report has no names, conversations, addresses, push endpoints or session descriptions. Errors are shortened, and everything that looks like an address or a token is removed.
