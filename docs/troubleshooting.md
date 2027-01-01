# Troubleshooting

Start with the two pages that know most: Settings → Diagnostics in Nemux Talk for one device, and Administration settings → Nemux Talk → Overview for the server. Both offer a report without names, addresses and secrets.

| Problem | Look at |
| --- | --- |
| The app does not open after an update | `occ status` says `needsDbUpgrade: true`: run `occ upgrade` and, if it was on, `occ maintenance:mode --off` |
| An error page directly after an update | PHP still has old files in its cache. Wait a minute, or [reload PHP](installation.md#update). Nothing else has to be restarted |
| The old version is still there | Reload the window, or close every window of Nemux Talk once. "An update is ready" must be accepted |
| "App is not compatible" | [Supported versions](compatibility.md#server) |
| Nemux Talk is not in the menu | Is the app limited to a group? `occ app:list`, and Administration → Apps |
| No notifications | [Steps and what they mean](admin/notifications.md#when-nothing-arrives) |
| A notification, but no ringing | [A limit of web apps](notifications.md) |
| No sound in the open app | Settings → Sounds: mute, volume, profile. "Do not disturb" in Nextcloud. Tap once into the window after it was opened |
| Two notifications for everything | Web push of Nextcloud is on in the same browser. Switch off one of them |
| A call connects, and somebody hears nothing | Right microphone and loudspeaker? They can be changed in the call. Then [Sound in calls](architecture/audio-pipeline.md) |
| No connection from mobile data or from another company | The TURN server of Talk: Administration settings → Talk |
| No theme to choose | The administrator has fixed it |
| The name or icon on the home screen is old | [Installed apps](admin/branding.md#installed-apps) |
| Official Talk shall not be in the menu | See below |

## Hiding the official Talk in the menu

Nextcloud has no public way to take the entry of one app out of the menu for everybody, and Nemux Talk does not patch other apps or hide things with CSS. What works today:

- Each person can move apps in Personal settings → Appearance and accessibility → Navigation bar settings, and choose Nemux Talk as the default app there.
- An administrator can set the default app for everybody in Administration settings → Theming.

Do not limit or disable Talk itself: Nemux Talk needs it.

## Reporting a problem

Add the report from Diagnostics, the version, the browser and the system. Never add names, conversations, addresses of your server or tokens. [Issues](https://github.com/Nemu-x/Nemux-Talk/issues), or [privately](../SECURITY.md) for security problems.
