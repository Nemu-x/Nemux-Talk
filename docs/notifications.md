# Notifications: what to expect

How they are built: [Architecture](architecture/webpush.md). Setup for administrators: [Notifications](admin/notifications.md).

## By state of the app

| State | Message | Incoming call |
| --- | --- | --- |
| In front, this conversation open | nothing extra, the message is there | page for answering, ringtone |
| In front, something else open | sound of the app | page for answering, ringtone |
| In the background, still running | notification | silent notification if the window rings already, otherwise one with the sound of the system |
| Closed | notification | notification with the sound of the system, **once** |
| Screen locked | the same, as far as the system shows notifications there | the same. It can be opened from there, but not answered |
| Put to sleep by the system | as soon as the push service wakes the browser up | the same. After 45 seconds the push is dropped, and a missed call arrives instead |

## What a notification does

- One per conversation. A new message replaces the older one, and a call the earlier call.
- A missed call replaces the notification of the call. Answering or declining, here or on another device, removes it. On Apple devices only the app on that device can do this, because Safari ends subscriptions that receive silent pushes.
- A call that is over is also removed by the next push and by the next start of the app.
- A tap on a call asks the server first. Nothing rings for a call that is over.
- A button "Mark as read" can be switched on under Settings → Notifications, for each device. **It is off at first**, because many systems also show it on the locked screen. It marks the whole conversation, without opening the app. If the notification is for somebody else than the person who is signed in now, or if the button was switched off in the meantime, nothing is marked and the conversation opens instead.
- Name and text can be switched off, for the person or for the whole server.

## By system

| System | Limits |
| --- | --- |
| Android | The sound and vibration of a notification belong to the channel of the browser, and the settings of the system win. Battery saving of some manufacturers delays pushes. Buttons are shown when the notification is open |
| iPhone, iPad | Only for an app on the Home Screen, from iOS 16.4. No buttons, no vibration, no staying on the screen |
| Windows, Linux | The browser has to run, also without a window. Chrome and Edge can do that |
| macOS | Chrome: the browser has to run. Safari: also without |

**No web app can ring like a telephone while it is closed.** There is one sound, no screen for answering over the lock screen, and no way around do not disturb. Nemux Talk does not pretend otherwise, does not repeat pushes to imitate ringing, and keeps no connection in the background. Who needs real ringing on a locked phone should keep the official Talk app there. Both work next to each other.

What has been seen on real devices is in the [device matrix](testing/webpush-device-matrix.md).
