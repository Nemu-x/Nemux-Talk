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
  objectType: string
  objectId: string
  hasPassword: boolean
  isCustomAvatar: boolean
  listable: number
  messageExpiration: number
  lobbyTimer: number
  defaultPermissions: number
  /** See "Call recording status" in docs/constants.md of Talk. */
  callRecording: number
  breakoutRoomMode: number
  isImportant: boolean
  isSensitive: boolean
  hiddenPinnedId: number
  hasScheduledMessages: number
  /** Talk 24. */
  tagIds: string[]
  /** Set for conversations of another server. */
  remoteServer: string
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
  /** What this person may do, with the defaults of the conversation applied. */
  permissions: number
  /** What was set for this person, 0 when the defaults apply. */
  attendeePermissions: number
  status?: string
}

/** A folder of the list, the same one as in the official Talk. Talk 24. */
export interface ConversationTag {
  id: string
  name: string
  sortOrder: number
  collapsed: boolean
  type: string
}

export interface Meeting {
  name: string
  description: string
  link: string
  start: number
  end: number
  token: string
  roomName: string
  roomType: number
  /** When the call has begun, 0 without a call. */
  activeSince: number
  invited: number
  accepted: number
}

export interface Calendar {
  uri: string
  name: string
  color: string
}

export interface ScheduledMessage {
  id: string
  message: string
  sendAt: number
  silent: boolean
  threadId: number
}

export interface Reminder {
  token: string
  messageId: number
  message: string
  messageParameters: Record<string, RichObject>
  actorDisplayName: string
  timestamp: number
}

export interface Poll {
  id: number
  question: string
  options: string[]
  actorType: string
  actorId: string
  actorDisplayName: string
  /** 0 open, 1 closed, 2 draft. */
  status: number
  /** 0 public, 1 hidden until it is closed. */
  resultMode: number
  maxVotes: number
  numVoters: number
  votedSelf: number[]
  /** Votes by the number of the option, empty while they are hidden. */
  votes: Record<number, number>
  details: { name: string; actorType: string; actorId: string; optionId: number }[]
}

export interface Reaction {
  actorType: string
  actorId: string
  actorDisplayName: string
  timestamp: number
}

export interface Ban {
  id: number
  displayName: string
  internalNote: string
  bannedTime: number
}

/** A message that the search of Nextcloud has found. */
export interface FoundMessage {
  token: string
  id: number
  title: string
  subline: string
  timestamp: number
  threadId?: number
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
  attendee?: { notificationLevel: number }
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
