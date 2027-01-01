import type { Emitter, SignalingSettings } from '@nemux/shared'

/** A session in the room, normalised from both signaling backends. */
export interface SignalingUser {
  sessionId: string
  nextcloudSessionId: string
  userId: string | null
  displayName: string
  inCall: number
  internal: boolean
}

/** Message exchanged between two call participants, wire compatible with Nextcloud Talk. */
export interface PeerMessage {
  type: string
  to?: string
  from?: string
  sid?: string
  roomType?: string
  broadcaster?: string
  payload?: unknown
}

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed'

export interface SignalingEvents {
  state: ConnectionState
  /** Full list of sessions currently in the joined room. */
  users: SignalingUser[]
  message: PeerMessage
  /** The moderator ended the call for everyone. */
  callEnded: void
  /** Own session changed; existing peer connections are no longer valid. */
  sessionChanged: string
  /** New chat messages exist in the given conversation. */
  chatChanged: string
  roomsChanged: void
  /** The conversation is gone, or this session was replaced by another one. */
  sessionLost: 'conflict' | 'removed'
}

export interface Signaling extends Emitter<SignalingEvents> {
  readonly kind: 'internal' | 'external'
  readonly settings: SignalingSettings
  readonly sessionId: string
  readonly users: SignalingUser[]
  /** True when media flows through the High Performance Backend (SFU). */
  readonly mcu: boolean
  joinRoom(token: string, nextcloudSessionId: string): Promise<void>
  leaveRoom(): Promise<void>
  send(message: PeerMessage): void
  requestOffer(sessionId: string, roomType: string): void
  sendOffer(sessionId: string, roomType: string): void
  close(): void
}

export function parseUser(raw: Record<string, unknown>): SignalingUser {
  const pick = (...keys: string[]) => {
    for (const key of keys) if (typeof raw[key] === 'string' && raw[key] !== '') return raw[key] as string
    return ''
  }
  const sessionId = pick('sessionId', 'sessionid')
  return {
    sessionId,
    nextcloudSessionId: pick('nextcloudSessionId', 'nextcloudsessionid', 'roomsessionid') || sessionId,
    userId: pick('userId', 'userid') || null,
    displayName: pick('displayName', 'displayname'),
    inCall: typeof raw.inCall === 'number' ? raw.inCall : 0,
    internal: raw.internal === true,
  }
}
