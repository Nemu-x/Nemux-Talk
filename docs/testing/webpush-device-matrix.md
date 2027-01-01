# Push on real devices

CI checks the protocol, the service worker and the handling of notifications, with a stand-in for the push service of the browser. It cannot show that a phone with a locked screen wakes up. Only a person with a device can, and this page collects the results.

**Tested so far:** Firefox on Android as installed app, by hand, with alpha 1, Nextcloud 34.0.7 and Talk 24.0.11. Messages arrived in the background and with the app closed, and incoming calls in the background. The versions of Android and Firefox and the other steps below were not written down, so this row is only partly done. With alpha 2 the owner has seen messages and calls arrive on the phone with the app closed, and the ringtone with the app open. The steps below have not been written down one by one yet.

| # | System | Browser | Messages | Call rings | Missed call | Click opens chat | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Android | Chrome, installed | | | | | pending |
| 2 | Android | Firefox, installed | alpha 1 and 2: arrive, also with the app closed | alpha 1 and 2: notification arrives. Ringtone with the app open | | | partly |
| 3 | Android | Edge, installed | | | | | pending |
| 4 | iOS 16.4 or newer | Home Screen app | | | | | pending |
| 5 | iPadOS 16.4 or newer | Home Screen app | | | | | pending |
| 6 | Windows | Chrome | | | | | pending |
| 7 | Windows | Edge | | | | | pending |
| 8 | Windows or Linux | Firefox | | | | | pending |
| 9 | macOS | Safari | | | | | pending |
| 10 | macOS | Chrome | | | | | pending |

## How to test

You need a test server with HTTPS, two accounts, and the official Talk client for the second account.

1. Install Nemux Talk from the menu of the browser. On iPhone and iPad: Share → Add to Home Screen, and open it from there.
2. Settings → Notifications → Turn on. Wait until all steps up to "Confirmed through the push service" are checked.
3. Send the test notification.
4. Close the app completely: swipe it out of the list of recent apps, close all windows. Lock the screen. Wait five minutes.
5. Write to this account from the official Talk client. Note the delay.
6. Call this account from the official Talk client. The notification must appear while it rings. Tap it. The conversation opens, and camera and microphone stay off until you accept.
7. Call again and hang up before answering. The notification must change to a missed call.
8. Do 5 to 7 the other way round: write and call from Nemux Talk, and receive in the official client.
9. Restart the device, do not open the app, and repeat step 5.
10. Repeat step 5 after a night with the device unplugged.
11. Turn off previews and repeat step 5. No name and no text may be visible on the lock screen.
12. Mute the conversation, then set "do not disturb". Nothing may arrive.
13. Sign out in the normal Nextcloud web interface of the same browser. Nothing may arrive any more.

On desktops the browser itself has to run in the background. Chrome and Edge can do that after their last window is closed; Firefox and Safari behave differently per system.

Add a row with system version, browser version, versions of Nextcloud, Talk and Nemux Talk, date, and what you saw. Do not add names, addresses or screenshots of conversations.
