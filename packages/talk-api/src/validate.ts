import type {
  ChatMessage,
  ConversationTag,
  FoundMessage,
  Meeting,
  Participant,
  Poll,
  Reminder,
  RichObject,
  Room,
  ScheduledMessage,
} from '@nemux/shared'

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : [])

/** PHP encodes an empty map as [], so arrays are treated as "no entries". */
function record(value: unknown): Raw {
  return isRaw(value) && !Array.isArray(value) ? value : {}
}

function richObjects(value: unknown): Record<string, RichObject> {
  const out: Record<string, RichObject> = {}
  for (const [key, item] of Object.entries(record(value))) {
    if (!isRaw(item)) continue
    const entry: RichObject = { type: str(item.type), id: String(item.id ?? ''), name: str(item.name) }
    for (const [name, field] of Object.entries(item)) {
      if (!(name in entry) && (typeof field === 'string' || typeof field === 'number')) {
        entry[name] = String(field)
      }
    }
    out[key] = entry
  }
  return out
}

/** Returns null for anything that is not a usable message instead of trusting the server blindly. */
export function parseMessage(value: unknown): ChatMessage | null {
  if (!isRaw(value) || typeof value.id !== 'number') return null
  const reactions: Record<string, number> = {}
  for (const [emoji, count] of Object.entries(record(value.reactions))) reactions[emoji] = num(count)
  const parent = isRaw(value.parent)
    ? value.parent.deleted === true && typeof value.parent.message !== 'string'
      ? { id: num(value.parent.id), deleted: true as const }
      : (parseMessage(value.parent) ?? undefined)
    : undefined
  return {
    id: value.id,
    token: str(value.token),
    actorType: str(value.actorType),
    actorId: str(value.actorId),
    actorDisplayName: str(value.actorDisplayName),
    timestamp: num(value.timestamp),
    message: str(value.message),
    messageParameters: richObjects(value.messageParameters),
    systemMessage: str(value.systemMessage),
    messageType: str(value.messageType, 'comment'),
    isReplyable: value.isReplyable === true,
    markdown: value.markdown === true,
    referenceId: str(value.referenceId),
    reactions,
    reactionsSelf: Array.isArray(value.reactionsSelf) ? value.reactionsSelf.map(String) : undefined,
    deleted: value.deleted === true || value.messageType === 'comment_deleted',
    silent: value.silent === true,
    lastEditTimestamp: num(value.lastEditTimestamp) || undefined,
    threadId: num(value.threadId) || undefined,
    isThread: value.isThread === true,
    threadTitle: str(value.threadTitle),
    threadReplies: num(value.threadReplies),
    parent,
  }
}

export function parseMessages(value: unknown): ChatMessage[] {
  return Array.isArray(value)
    ? value.map(parseMessage).filter((message): message is ChatMessage => message !== null)
    : []
}

export function parseRoom(value: unknown): Room | null {
  if (!isRaw(value) || typeof value.token !== 'string' || value.token === '') return null
  return {
    id: num(value.id),
    token: value.token,
    type: num(value.type),
    name: str(value.name),
    displayName: str(value.displayName) || str(value.name) || value.token,
    description: str(value.description),
    actorId: str(value.actorId),
    actorType: str(value.actorType),
    attendeeId: num(value.attendeeId),
    participantType: num(value.participantType),
    permissions: num(value.permissions),
    readOnly: num(value.readOnly),
    hasCall: value.hasCall === true,
    callFlag: num(value.callFlag),
    callStartTime: num(value.callStartTime),
    canStartCall: value.canStartCall === true,
    canLeaveConversation: value.canLeaveConversation === true,
    canDeleteConversation: value.canDeleteConversation === true,
    isFavorite: value.isFavorite === true,
    isArchived: value.isArchived === true,
    lastActivity: num(value.lastActivity),
    lastReadMessage: num(value.lastReadMessage),
    lastCommonReadMessage: num(value.lastCommonReadMessage),
    lastMessage: parseMessage(value.lastMessage) ?? undefined,
    lastPinnedId: num(value.lastPinnedId),
    notificationLevel: num(value.notificationLevel),
    notificationCalls: num(value.notificationCalls, 1),
    unreadMessages: num(value.unreadMessages),
    unreadMention: value.unreadMention === true,
    unreadMentionDirect: value.unreadMentionDirect === true,
    avatarVersion: str(value.avatarVersion),
    sessionId: str(value.sessionId, '0'),
    lobbyState: num(value.lobbyState),
    recordingConsent: num(value.recordingConsent),
    mentionPermissions: num(value.mentionPermissions),
    objectType: str(value.objectType),
    objectId: str(value.objectId),
    hasPassword: value.hasPassword === true,
    isCustomAvatar: value.isCustomAvatar === true,
    listable: num(value.listable),
    messageExpiration: num(value.messageExpiration),
    lobbyTimer: num(value.lobbyTimer),
    defaultPermissions: num(value.defaultPermissions),
    callRecording: num(value.callRecording),
    breakoutRoomMode: num(value.breakoutRoomMode),
    isImportant: value.isImportant === true,
    isSensitive: value.isSensitive === true,
    hiddenPinnedId: num(value.hiddenPinnedId),
    hasScheduledMessages: num(value.hasScheduledMessages),
    tagIds: Array.isArray(value.tagIds) ? value.tagIds.map(String) : [],
    remoteServer: str(value.remoteServer),
    status: str(value.status) || undefined,
    statusIcon: str(value.statusIcon) || null,
    statusMessage: str(value.statusMessage) || null,
  }
}

export function parseRooms(value: unknown): Room[] {
  return Array.isArray(value) ? value.map(parseRoom).filter((room): room is Room => room !== null) : []
}

export function parseParticipants(value: unknown): Participant[] {
  return list(value).map((item) => ({
    attendeeId: num(item.attendeeId),
    actorType: str(item.actorType),
    actorId: str(item.actorId),
    displayName: str(item.displayName) || str(item.actorId),
    participantType: num(item.participantType),
    inCall: num(item.inCall),
    sessionIds: Array.isArray(item.sessionIds) ? item.sessionIds.map(String) : [],
    permissions: num(item.permissions),
    attendeePermissions: num(item.attendeePermissions),
    status: str(item.status) || undefined,
  }))
}

export const parseTags = (value: unknown): ConversationTag[] =>
  list(value)
    .map((item) => ({
      id: String(item.id ?? ''),
      name: str(item.name),
      sortOrder: num(item.sortOrder),
      collapsed: item.collapsed === true,
      type: str(item.type),
    }))
    .filter((item) => item.id !== '')
    .sort((a, b) => a.sortOrder - b.sortOrder)

export const parseMeetings = (value: unknown): Meeting[] =>
  list(value)
    .map((item) => ({
      name: str(item.eventName),
      description: str(item.eventDescription),
      link: str(item.eventLink),
      start: num(item.start),
      end: num(item.end),
      token: str(item.roomToken),
      roomName: str(item.roomDisplayName) || str(item.roomName),
      roomType: num(item.roomType),
      activeSince: num(item.roomActiveSince),
      invited: num(item.invited),
      accepted: num(item.accepted),
    }))
    .filter((item) => item.token !== '' && item.start > 0)
    .sort((a, b) => a.start - b.start)

export const parseScheduled = (value: unknown): ScheduledMessage[] =>
  list(value)
    .map((item) => ({
      id: String(item.id ?? ''),
      message: str(item.message),
      sendAt: num(item.sendAt),
      silent: item.silent === true,
      threadId: num(item.threadId),
    }))
    .filter((item) => item.id !== '')
    .sort((a, b) => a.sendAt - b.sendAt)

export const parseReminders = (value: unknown): Reminder[] =>
  list(value)
    .map((item) => ({
      token: str(item.roomToken),
      messageId: num(item.messageId),
      message: str(item.message),
      messageParameters: richObjects(item.messageParameters),
      actorDisplayName: str(item.actorDisplayName),
      timestamp: num(item.reminderTimestamp),
    }))
    .filter((item) => item.token !== '' && item.messageId > 0)
    .sort((a, b) => a.timestamp - b.timestamp)

export function parsePoll(value: unknown): Poll | null {
  if (!isRaw(value) || typeof value.id !== 'number') return null
  const votes: Record<number, number> = {}
  // The server calls them "option-0", "option-1" and so on. An empty map arrives as a list.
  for (const [name, count] of Object.entries(record(value.votes))) {
    const index = Number(name.replace('option-', ''))
    if (Number.isInteger(index)) votes[index] = num(count)
  }
  return {
    id: value.id,
    question: str(value.question),
    options: Array.isArray(value.options) ? value.options.map(String) : [],
    actorType: str(value.actorType),
    actorId: str(value.actorId),
    actorDisplayName: str(value.actorDisplayName),
    status: num(value.status),
    resultMode: num(value.resultMode),
    maxVotes: num(value.maxVotes),
    numVoters: num(value.numVoters),
    votedSelf: Array.isArray(value.votedSelf) ? value.votedSelf.map(Number) : [],
    votes,
    details: list(value.details).map((item) => ({
      name: str(item.actorDisplayName),
      actorType: str(item.actorType),
      actorId: str(item.actorId),
      optionId: num(item.optionId),
    })),
  }
}

export function parseFound(value: unknown, token = ''): FoundMessage[] {
  return list(record(value).entries).flatMap((entry) => {
    const attributes = record(entry.attributes)
    const id = Number(attributes.messageId)
    const conversation = str(attributes.conversation) || token
    if (!Number.isInteger(id) || id <= 0 || !conversation) return []
    return [
      {
        token: conversation,
        id,
        title: str(entry.title),
        subline: str(entry.subline),
        timestamp: Number(attributes.timestamp) || 0,
        threadId: Number(attributes.threadId) || undefined,
      },
    ]
  })
}
