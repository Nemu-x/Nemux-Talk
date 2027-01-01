# Sounds

Settings → Sounds.

## Profiles

| Profile | Character |
| --- | --- |
| Nemux | wooden bars with a little glass, the default |
| Minimal | short, nearly pure tones |
| Classic | the two bells of a telephone, softened |
| Professional | quiet and even, for offices |
| Soft | slow and warm |
| Silent | nothing; vibration stays |

Each one has ten sounds: incoming call, ringback while calling, message, mention, call connected, call ended, somebody joins, somebody leaves, connection lost, call failed.

- Three volumes: ringtone, messages, calls. Each sound can be switched off, or all of them at once.
- The play button is only for this device. It calls nobody, sends nothing, and also plays a sound that is switched off.
- The switch for call sounds in Talk, "do not disturb" and the switch of the administrator count as well.
- The settings of alpha 2 are taken over: the volume, the switches, and the soft ringtone as the profile Soft.

## When something sounds

| Event | Sound |
| --- | --- |
| Incoming call, app open | ringtone every 4 seconds, until somebody answers, declines or gives up, or the call is over for another reason |
| Message, app in front, another conversation open | message or mention, once for several at the same time |
| Message or call, app in the background or closed | the sound of the **system** for notifications. A web app cannot choose it. [What to expect](notifications.md) |

Browsers keep quiet until a page was used for the first time. A call that rings by then gets audible with the first tap. A sound that could not play in its moment is dropped, not played later.

## Where the sounds come from

They were written for Nemux Talk and are calculated in the browser from notes and simple waves ([`synth.ts`](../apps/web/src/lib/synth.ts)). There are no recordings, no audio files, no samples of others and no downloads, so no other licence applies than the one of Nemux Talk.

To listen to them without the app: `node scripts/export-sounds.mjs build/sounds` writes WAV files. The workflow Maintenance offers the same files as the artifact `sounds`.

[Tests](../tests/unit/sounds.test.ts) check that no sound is clipped, clicks or is too long. Whether they are pleasant is a matter of taste that only people can answer.
