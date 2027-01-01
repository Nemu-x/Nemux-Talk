# Notifications for administrators

Notifications work after the installation. There is nothing to switch on, and no account with a third party.

## Requirements

- HTTPS with a certificate that browsers accept
- The server can reach the push services of the browsers on port 443:

| Browser | Host |
| --- | --- |
| Chrome, Edge on Android, Samsung Internet, Brave | `fcm.googleapis.com` |
| Firefox | `*.push.services.mozilla.com` |
| Safari, all browsers on iPhone and iPad | `*.push.apple.com` |
| Edge on Windows | `*.notify.windows.com` |

The proxy settings of Nextcloud are used.

- Background jobs with cron. They repeat deliveries that failed.
- PHP-FPM is recommended. The answer to the sender is finished before anything is sent. With `mod_php` the sending is limited to 3 seconds per request, and the rest waits for the next background job.

## Settings

```sh
# Turn push off and on
occ config:app:set nemux_talk push_enabled --value false --type boolean
occ config:app:set nemux_talk push_enabled --value true --type boolean

# Never send within a web request. Needs a worker, or calls arrive too late:
occ config:app:set nemux_talk push_delivery --value job
occ background-job:worker 'OCA\NemuxTalk\Push\DeliverJob'

# Contact for the push services, an https: or mailto: address. Default: the address of the server
occ config:app:set nemux_talk push_contact --value mailto:admin@example.com

# More push services, host or host:port, separated by commas
occ config:app:set nemux_talk push_hosts --value push.example.com

# New key. Devices register again when Nemux Talk is opened there
occ nemux_talk:push:rotate-keys
```

`has_internet_connection = false` in `config.php` turns push off as well.

## Large servers

Nothing is asked periodically per person or per conversation. Work starts with a notification of Talk and concerns only people who have registered a device. Many recipients are handled in groups of 100 with at most 20 requests at once. When the time is up, the rest goes into the queue.

For servers with many active people, use PHP-FPM, a distributed cache (Redis) and a permanent worker as above.

## Next to the notifications of Nextcloud

The Notifications app keeps its list, its settings, its mobile pushes and its own web push. Nemux Talk neither changes nor needs it. Who turns on web push in both gets two notifications.

## Conflicts with other apps

Apps that turn the whole Nextcloud into a PWA can remove the service workers of all other apps, or answer requests for manifests and workers themselves. At commit `b2debcf`, [pwa_suite](https://github.com/manuelbernalcarvajal/pwa_suite) does both. Nemux Talk avoids the names that it intercepts. Still, opening a page of Nextcloud with such an app removes the worker of Nemux Talk in that browser, and with it the notifications, until Nemux Talk is opened again. Do not use both together.

## Sound of calls

A notification of a call asks for sound and vibration, stays on the screen, has high urgency and lives for 45 seconds. What the system makes of it is its own decision: Android plays the sound of notifications **once**, and the channel of the browser can be set to silent in the settings of the system. A web app cannot ring without an end while it is closed, and it cannot answer on the lock screen.

With the app open there is a real [ringtone](../sounds.md). People choose it in Settings → Sounds. [What to expect in every state and on every system](../notifications.md).

A tap on the notification asks the server first. If the call is still there, the page for answering opens. If not, there is a hint that it is over, and nothing rings.

## When nothing arrives

Administration settings → Nemux Talk shows [numbers, times and the state of the queue](diagnostics.md). Settings → Notifications in Nemux Talk shows each step on that device.

| Open step | Look at |
| --- | --- |
| Service worker | HTTPS, private windows, another PWA app |
| Permission | settings of the browser and of the system; on iPhone the app must be on the Home Screen |
| Subscription stored on the server | "could not reach the push service": firewall, proxy |
| Confirmed through the push service | battery saving, do not disturb, network of the device |

The log names the push service and its answer. `occ background-job:list --class 'OCA\NemuxTalk\Push\DeliverJob'` shows when failed deliveries were repeated last.

## Removing the app

Disabling or removing the app deletes all subscriptions, the queue and the key. Empty tables and the branding stay. To delete the branding too, run `occ nemux_talk:purge` before removing the app. Browsers keep an inactive worker for the path of Nemux Talk until the site data is cleared; it does nothing outside this path.
