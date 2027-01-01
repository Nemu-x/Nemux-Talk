# Life of a call

One state machine for both kinds of signaling. The states between joining and the end live in [`lifecycle.ts`](../../packages/call-engine/src/lifecycle.ts) and [`engine.ts`](../../packages/call-engine/src/engine.ts). Ringing for an incoming call and the last screen belong to the [call store](../../apps/web/src/stores/call.ts).

```mermaid
stateDiagram-v2
    [*] --> incoming: a conversation has a new call
    incoming --> joining: accept
    incoming --> [*]: decline, 45 seconds, caller gives up
    [*] --> joining: call somebody
    joining --> ringing: one-to-one, nobody there yet
    joining --> waiting: group, nobody there yet
    joining --> connecting: somebody is there
    ringing --> connecting: answered
    waiting --> connecting: somebody joins
    connecting --> connected: media in both directions
    connected --> reconnecting: connection lost
    reconnecting --> connected
    connected --> waiting: group, everybody else left
    connecting --> failed: all attempts used
    connected --> ended
    reconnecting --> ended
    ringing --> ended: no answer for 60 seconds
    ended --> [*]: 3.5 seconds, or "call again"
```

"Connected" needs the own upstream too. With the High Performance Backend it has a connection of its own, and hearing the others says nothing about being heard.

## Who ends a call

| | One-to-one | Group |
| --- | --- | --- |
| The other person leaves | The call ends here as well | The list of people changes, the call goes on, also for the last person |
| This person leaves | `DELETE call/{token}` for the own session | the same |
| End for everyone | not offered | moderators only, `all=true`; Talk checks the permission |
| Removed by a moderator, or the call was ended | ends here | ends here |
| Nobody answers for 60 seconds | ends with "no answer" | keeps waiting |

Nemux Talk never ends a call for others by itself. It only leaves it.

### Left, or only disconnected?

Somebody who loses the network for a moment disappears from the list and comes back with a new session. So leaving is not believed at once:

1. The person is missing from the list. The state changes to "reconnecting".
2. After 2 seconds the server is asked with `GET call/{token}` who is still in the call.
3. Nobody else: the call ends, camera and microphone stop, and the screen says "Call ended".
4. Still listed, or no answer: ask again every 2 seconds, for 30 seconds at most. Then the call ends with "connection lost".

### What the end does

In this order, and for every reason: timers and sounds stop, peer connections close, camera, microphone and screen are released, the own session leaves the call on the server. Then the last screen appears with its sound, and the conversation is there again.

## Problem in alpha 1: waiting forever

When the other person hung up, the desktop kept showing "Waiting for others". The engine had one rule for all conversations: an empty call waits. That is right for groups and wrong for two people. Now the kind of conversation decides, as described above.

## Problem in alpha 1: "This does not exist, or you have no access to it"

Talk answers `404` to "join the call" when the session of this browser in the conversation is gone. That happens when

- the computer slept or the High Performance Backend lost the connection for about 30 seconds, and told Talk,
- the same conversation was opened in Talk in another tab. Both share one session of the browser, and the last one wins.

Nemux Talk remembered that it had joined and did not do so again. The call then failed, or worked on one side only. Now a `404` makes it join the conversation again and repeat the request once. A test deletes the sessions on the server and calls.

## Limits

- Talk has no message for "declined". The caller sees "ringing" until the time is up. Declining stops the ringing only on this device.
- A window that is closed leaves the call. A browser that crashes, or a phone without power, cannot do that. In a one-to-one call the other side then asks the server while the connection is down, and ends after 30 to 60 seconds. In a group the person disappears after the timeout of Talk.
