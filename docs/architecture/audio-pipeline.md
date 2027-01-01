# The way of the sound

From one microphone to the other speaker, where it can stop, and what is known about the missing sound in alpha 1.

```mermaid
flowchart LR
    Mic[Microphone] --> Track[Local track]
    Track --> Out[Own connection]
    Out -- direct or TURN --> In[Connection of the other side]
    Out -- HPB --> Janus[Media server] --> In
    In --> Element["audio element per person"] --> Speaker
```

| Step | Code | Notices a problem by |
| --- | --- | --- |
| Microphone | [`media.ts`](../../packages/call-engine/src/media.ts) | An error while opening, or the end of the track. Both are shown, and the call goes on without a microphone |
| Join | `enterCall` in [`engine.ts`](../../packages/call-engine/src/engine.ts) | `404`: join the conversation again, then repeat once |
| Own connection | `publish`, [`peer.ts`](../../packages/call-engine/src/peer.ts) | State of the connection, and sent bytes that do not grow |
| Connection to the other side | `connectTo`, `negotiate` | State of the connection, and received bytes that do not grow while the other side says that its microphone is on |
| Playback | [`RemoteAudio.vue`](../../apps/web/src/components/RemoteAudio.vue) | A refused `play()`. A button then starts the sound |

Two rules follow from this:

- **Each person has an `<audio>` element of their own** that gets only the sound. Turning a camera on or off does not touch it.
- **"Connected" needs both directions.** With the High Performance Backend the own stream has its own connection. While that one is missing, the screen does not say "connected".

The moving bars of the own microphone come before the first network step. They prove that the microphone works, and nothing else.

## Repair

| Case | What happens |
| --- | --- |
| Connection is `failed`, or `disconnected` for some seconds | Direct: ICE restart by the side that made the offer. Backend: ask for the stream again, or leave and join again for the own stream |
| Own stream is not up in time | Leave and join again. A second offer alone would meet the half finished connection in the backend |
| Connection is up but silent although sound is expected | Renew it. This is limited, so two broken sides do not reconnect forever |
| The session in the conversation is gone | Join the conversation again, also on the signaling server |
| Access to TURN has run out in a window that was open for long | Settings are loaded again before every call |

## Problem in alpha 1: connected, but not heard

**Report.** A desktop browser called Firefox on Android through a High Performance Backend with TURN. The microphone indicator on the desktop moved, the call looked connected, and no sound arrived. The message "This does not exist, or you have no access to it" appeared while the call was set up.

**Not a general fault.** The client of alpha 1 was run against the new tests. Chromium ↔ Firefox and Firefox ↔ Firefox delivered and played sound, direct and through the backend.

**Reproduced with alpha 1, and fixed:**

1. *The server had dropped the session of the window.* The call never reached the other person, with the same message as in the report. Talk answers `404`, and alpha 1 did not join the conversation again. With the backend there was a second fault behind it: the signaling server answers a repeated join of the same conversation with `already_joined` and keeps the **old** session, so the others never see the new one. Now the conversation is left there first.
2. *The media server restarted during the call.* Alpha 1 did not get the sound back within 90 seconds.

**Found in the code and fixed, but not reproduced:**

- A failed own stream was not visible. The screen said "connected" as soon as the other person could be heard.
- Access to TURN is valid for a limited time and was loaded only once per window.
- A connection that was up but carried nothing was never repaired.

**Not proven:** which of these it was on the server of the report. The message fits the first one. The test on that server has to be repeated by a person, with the [checklist](../testing/manual-alpha2-checklist.md).

**Still possible:** Android can send the sound of a call to the earpiece instead of the loudspeaker while the microphone is open. Browsers on Android do not all let a page choose. Hold the phone to the ear, or connect a headset, before looking further.

## Finding the place

Run Settings → Diagnostics on **both** sides during the call and compare:

1. Sender: is the local track `live` and not `muted`?
2. Sender: is the `send` connection `connected`, and do the sent bytes grow?
3. Receiver: do the received bytes grow?
4. Receiver: does the energy grow? Bytes without energy are silence.
5. Energy grows, but nothing can be heard: output device, volume, earpiece.

The first "no" is the place. [More about the report](../admin/diagnostics.md#for-everybody)

## How it is tested

Real browsers, real connections, a generated beep, and a measurement of the **decoded** sound. See [testing](../testing.md#calls). No test listens to a real loudspeaker.
