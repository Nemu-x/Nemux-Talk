# Manual checklist for alpha 2

CI proves the parts in the [table of tests](../testing.md). This list is what only people with devices can answer. Nothing here is ticked until somebody has done it and written down the versions.

You need a test group of two people, two networks (for example Wi-Fi and mobile data), and the report from Settings → Diagnostics when something fails.

## Sound

- [ ] Desktop (Chrome) calls Android (Firefox): both hear each other
- [ ] The same in the other direction
- [ ] Desktop (Firefox) and Android (Chrome), both directions
- [ ] iPhone (Home Screen app) and desktop, both directions
- [ ] Nemux Talk and the Talk app for Android, both directions
- [ ] Nemux Talk and the Talk app for iOS, both directions
- [ ] Different networks, so that TURN is used
- [ ] Change the microphone and the loudspeaker during a call
- [ ] Headset and Bluetooth, also plugged in during a call
- [ ] Switch from Wi-Fi to mobile data during a call

## Hanging up

- [ ] The phone hangs up: the desktop shows "Call ended" within a few seconds, and the light of the camera goes out
- [ ] The desktop hangs up: the phone does the same
- [ ] The Talk app hangs up
- [ ] The caller gives up before the answer: the ringing stops
- [ ] Nobody answers for a minute
- [ ] Group: one leaves, the others go on

## Ringing

- [ ] App open: ringtone, full-screen page on a phone, dialog on a desktop
- [ ] App in the background, app closed, screen locked: what appears, and is there a sound?
- [ ] Tap on an old notification of a call: no ringing, but a hint that the call is over
- [ ] Do not disturb: no sound

## Notifications after the update from alpha 1

- [ ] A device that was registered with alpha 1 gets messages without doing anything
- [ ] The installed app is still the same app on the home screen
- [ ] The notifications of the official Talk still arrive

The rows for push are in the [device matrix](webpush-device-matrix.md).

## Administration

- [ ] The page shows the right versions, and the checks fit to the server
- [ ] Test notification arrives at the own device
- [ ] New name and icon appear in a new installation
- [ ] The login page of Nextcloud and the official Talk look as before
