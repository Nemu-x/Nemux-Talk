/**
 * States of a call, see docs/architecture/call-lifecycle.md. The engine covers everything
 * between "joining" and the end; ringing for an incoming call and the last screen of an
 * ended call belong to the interface.
 */
export type CallStatus =
  | 'idle'
  | 'joining'
  /** One-to-one, outgoing: the other person has not answered yet. */
  | 'ringing'
  /** Group: nobody else is there yet, which is a normal state and never ends the call. */
  | 'waiting'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'

export type EndReason =
  /** This side hung up. */
  | 'left'
  /** The other person hung up, or a moderator ended the call for everyone. */
  | 'ended'
  /** Nobody answered. */
  | 'timeout'
  /** The connection to the server or to the other person is gone for good. */
  | 'lost'

export interface Situation {
  /** Signaling is connected. */
  online: boolean
  direct: boolean
  outgoing: boolean
  /** Somebody else has been in this call before. */
  met: boolean
  /** Media has flowed before, so a missing connection is an interruption. */
  established: boolean
  /** Connections to the others; "no-media" needs none. */
  others: (RTCPeerConnectionState | 'no-media')[]
  /** The connection that carries the own media to the High Performance Backend, if there is one. */
  publisher: RTCPeerConnectionState | null
  exhausted: boolean
}

export function statusOf(call: Situation): Exclude<CallStatus, 'idle' | 'joining'> {
  if (!call.online) return 'reconnecting'
  if (!call.others.length) {
    if (!call.direct) return 'waiting'
    if (call.met) return 'reconnecting'
    return call.outgoing ? 'ringing' : 'connecting'
  }
  const receives = call.others.some((state) => state === 'connected' || state === 'no-media')
  // Hearing the others says nothing about being heard: the own media has its own connection.
  const sends = call.publisher === null || call.publisher === 'connected'
  if (receives && sends) return 'connected'
  if (call.exhausted) return 'failed'
  return call.established ? 'reconnecting' : 'connecting'
}
