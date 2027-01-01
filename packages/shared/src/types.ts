/** Subset of the Talk OpenAPI schemas (spreed v24.0.11, openapi-full.json) used by this client. */
export interface RichObject {
  type: string
  id: string
  name: string
  [key: string]: string | undefined
}

export interface ChatMessage {
  id: number
  token: string
  actorType: string
  actorId: string
  actorDisplayName: string
  timestamp: number
  message: string
  messageParameters: Record<string, RichObject>
  systemMessage: string
  messageType: string
  isReplyable: boolean
  markdown?: boolean
  referenceId?: string
  reactions: Record<string, number>
  reactionsSelf?: string[]
  deleted?: boolean
  silent?: boolean
  lastEditTimestamp?: number
  threadId?: number
  isThread?: boolean
  threadTitle?: string
  threadReplies?: number
  parent?: ChatMessage | { id: number; deleted: true }
}

export interface Room {
  id: number
  token: string
  type: number
  name: string
  displayName: string
  description: string
  actorId: string
  actorType: string
  attendeeId: number
  participantType: number
  permissions: number
  readOnly: number
  hasCall: boolean
  callFlag: number
  callStartTime: number
  canStartCall: boolean
  canLeaveConversation: boolean
  canDeleteConversation: boolean
  isFavorite: boolean
  isArchived?: boolean
  lastActivity: number
  lastReadMessage: number
  lastCommonReadMessage: number
  lastMessage?: ChatMessage
  lastPinnedId?: number
  notificationLevel: number
  notificationCalls: number
  unreadMessages: number
  unreadMention: boolean
  unreadMentionDirect: boolean
  avatarVersion: string
  sessionId: string
  lobbyState: number
  recordingConsent: number
  mentionPermissions?: number
  status?: string
  statusIcon?: string | null
  statusMessage?: string | null
}

export interface Participant {
  attendeeId: number
  actorType: string
  actorId: string
  displayName: string
  participantType: number
  inCall: number
  sessionIds: string[]
  status?: string
}

export interface IceServer {
  urls: string[]
  username?: string
  credential?: string
}

export interface SignalingSettings {
  signalingMode: string
  userId: string | null
  server: string
  ticket: string
  /** Only with the High Performance Backend. */
  helloAuthParams?: Record<string, Record<string, unknown>>
  stunservers: IceServer[]
  turnservers: IceServer[]
  federation?: unknown
}

export interface ThreadInfo {
  thread: { id: number; title: string; numReplies: number; lastActivity: number; roomToken: string }
  first?: ChatMessage | null
  last?: ChatMessage | null
}

export interface MentionSuggestion {
  id: string
  label: string
  source: string
  mentionId?: string
}

export interface ContactSuggestion {
  id: string
  label: string
  source: string
  subline?: string
  status?: { status?: string; message?: string | null; icon?: string | null } | ''
}

export interface TalkCapabilities {
  features: string[]
  'features-local'?: string[]
  config: Record<string, Record<string, unknown>>
  version?: string
}

export interface ServerCapabilities {
  version: string
  talk: TalkCapabilities | null
  /** Version of the push API of the nemux_talk app, 0 when it is missing or switched off. */
  push: number
  theming: { name?: string; color?: string }
}
