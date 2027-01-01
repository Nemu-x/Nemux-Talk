import type { ChatMessage, Participant, RichObject, Room } from '@nemux/shared'

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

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
    status: str(value.status) || undefined,
    statusIcon: str(value.statusIcon) || null,
    statusMessage: str(value.statusMessage) || null,
  }
}

export function parseRooms(value: unknown): Room[] {
  return Array.isArray(value)
    ? value.map(parseRoom).filter((room): room is Room => room !== null)
    : []
}

export function parseParticipants(value: unknown): Participant[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRaw).map((item) => ({
    attendeeId: num(item.attendeeId),
    actorType: str(item.actorType),
    actorId: str(item.actorId),
    displayName: str(item.displayName) || str(item.actorId),
    participantType: num(item.participantType),
    inCall: num(item.inCall),
    sessionIds: Array.isArray(item.sessionIds) ? item.sessionIds.map(String) : [],
    status: str(item.status) || undefined,
  }))
}
