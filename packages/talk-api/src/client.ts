import {
  type Ban,
  type Calendar,
  type ChatMessage,
  type ContactSuggestion,
  type ConversationTag,
  type FoundMessage,
  type Meeting,
  type MentionSuggestion,
  type Participant,
  type Poll,
  type Reaction,
  type Reminder,
  type Room,
  RoomType,
  type ScheduledMessage,
  ShareType,
  type SignalingSettings,
  type ThreadInfo,
} from '@nemux/shared'
import { Capabilities, parseCapabilities } from './capabilities'
import { ApiError, type OcsClient, path } from './http'
import {
  parseFound,
  parseMeetings,
  parseMessage,
  parseMessages,
  parseParticipants,
  parsePoll,
  parseReminders,
  parseRoom,
  parseRooms,
  parseScheduled,
  parseTags,
} from './validate'

const V4 = '/apps/spreed/api/v4'
const V3 = '/apps/spreed/api/v3'
const V1 = '/apps/spreed/api/v1'

export interface ChatPage {
  messages: ChatMessage[]
  /** Offset for the next page, null when there is nothing more. */
  lastGiven: number | null
  lastCommonRead: number | null
}

export interface SendOptions {
  referenceId: string
  replyTo?: number
  silent?: boolean
  threadId?: number
  threadTitle?: string
  /** The conversation of "replyTo" when it is another one. Talk 24, "private-reply". */
  replyToToken?: string
}

/** Somebody or something that can be added to a conversation. */
export interface Invitation {
  id: string
  source: string
}

export interface NewConversation {
  name: string
  description?: string
  /** Anybody with the link may come in. */
  isPublic?: boolean
  password?: string
  listable?: number
  lobby?: boolean
  emoji?: string
  /** Six hexadecimal digits without "#". */
  avatarColor?: string
  participants?: Invitation[]
  /** The one-to-one conversation that this one continues with more people. It stays as it is. */
  from?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

function requirePoll(data: unknown): Poll {
  const poll = parsePoll(data)
  if (!poll) throw new ApiError(200, 'Malformed poll in response')
  return poll
}

function requireRoom(data: unknown): Room {
  const room = parseRoom(data)
  if (!room) throw new ApiError(200, 'Malformed conversation in response')
  return room
}

/** Thin typed wrapper over the Talk OCS API; every route exists in spreed v24.0.11. */
export class TalkApi {
  constructor(readonly http: OcsClient) {}

  async capabilities(): Promise<Capabilities> {
    const { data } = await this.http.ocs('GET', '/cloud/capabilities')
    return new Capabilities(parseCapabilities(data))
  }

  async currentUser(): Promise<{ id: string; displayName: string }> {
    const { data } = await this.http.ocs<Record<string, unknown>>('GET', '/cloud/user')
    if (typeof data.id !== 'string') throw new ApiError(200, 'Malformed user in response')
    return { id: data.id, displayName: String(data['display-name'] ?? data.displayname ?? data.id) }
  }

  // --- conversations

  async rooms(modifiedSince?: number): Promise<{ rooms: Room[]; modifiedBefore: number }> {
    const { data, headers } = await this.http.ocs('GET', `${V4}/room`, {
      query: { includeStatus: true, modifiedSince: modifiedSince || undefined },
    })
    return {
      rooms: parseRooms(data),
      modifiedBefore: Number(headers.get('X-Nextcloud-Talk-Modified-Before') ?? 0),
    }
  }

  async room(token: string): Promise<Room> {
    return requireRoom((await this.http.ocs('GET', V4 + path`/room/${token}`)).data)
  }

  async createOneToOne(userId: string): Promise<Room> {
    const body = { roomType: 1, invite: userId, source: 'users' }
    return requireRoom((await this.http.ocs('POST', `${V4}/room`, { body })).data)
  }

  async createGroup(roomName: string, isPublic = false): Promise<Room> {
    return (await this.createConversation({ name: roomName, isPublic })).room
  }

  /**
   * One request with everybody, so a lost connection leaves no half-filled group. Whoever
   * the server could not add comes back in "missing".
   */
  async createConversation(options: NewConversation): Promise<{ room: Room; missing: Invitation[] }> {
    const people = options.participants ?? []
    const participants: Record<string, string[]> = {}
    // Adding somebody later calls a team "circles", here it is "teams".
    const kind = (source: string) => (source === 'circles' ? 'teams' : source)
    for (const { id, source } of people) (participants[kind(source)] ??= []).push(id)
    const body = {
      roomType: options.isPublic ? RoomType.Public : RoomType.Group,
      roomName: options.name,
      description: options.description || undefined,
      password: options.isPublic && options.password ? options.password : undefined,
      listable: options.listable,
      lobbyState: options.lobby ? 1 : undefined,
      emoji: options.emoji || undefined,
      avatarColor: options.emoji ? options.avatarColor : undefined,
      participants: people.length ? participants : undefined,
      objectType: options.from ? 'extended_conversation' : undefined,
      objectId: options.from,
    }
    const { data } = await this.http.ocs<{ invalidParticipants?: Record<string, unknown> }>(
      'POST',
      `${V4}/room`,
      { body },
    )
    const invalid = data.invalidParticipants ?? {}
    const missing = people.filter(({ id, source }) => {
      const ids = invalid[kind(source)]
      return Array.isArray(ids) && ids.includes(id)
    })
    return { room: requireRoom(data), missing }
  }

  /** A route that changes a conversation answers with its new state. */
  private async change(method: string, token: string, route: string, body?: object): Promise<Room> {
    return requireRoom((await this.http.ocs(method, V4 + path`/room/${token}` + route, { body })).data)
  }

  rename = (token: string, roomName: string) => this.change('PUT', token, '', { roomName })
  setDescription = (token: string, description: string) =>
    this.change('PUT', token, '/description', { description })
  setPublic = (token: string, on: boolean, password = '') =>
    this.change(on ? 'POST' : 'DELETE', token, '/public', on ? { password } : undefined)
  setPassword = (token: string, password: string) => this.change('PUT', token, '/password', { password })
  setListable = (token: string, scope: number) => this.change('PUT', token, '/listable', { scope })
  setReadOnly = (token: string, on: boolean) =>
    this.change('PUT', token, '/read-only', { state: Number(on) })
  /** "until" in seconds, 0 for a lobby that stays until a moderator ends it. */
  setLobby = (token: string, on: boolean, until = 0) =>
    this.change('PUT', token, '/webinar/lobby', { state: Number(on), timer: on && until ? until : null })
  setMessageExpiration = (token: string, seconds: number) =>
    this.change('POST', token, '/message-expiration', { seconds })
  setDefaultPermissions = (token: string, permissions: number) =>
    this.change('PUT', token, '/permissions/default', { permissions })
  setMentionPermissions = (token: string, mentionPermissions: number) =>
    this.change('PUT', token, '/mention-permissions', { mentionPermissions })
  setRecordingConsent = (token: string, on: boolean) =>
    this.change('PUT', token, '/recording-consent', { recordingConsent: Number(on) })
  setImportant = (token: string, on: boolean) => this.change(on ? 'POST' : 'DELETE', token, '/important')
  setSensitive = (token: string, on: boolean) => this.change(on ? 'POST' : 'DELETE', token, '/sensitive')
  setTags = (token: string, tagIds: string[]) => this.change('POST', token, '/tags', { tagIds })

  async setAvatar(token: string, picture: Blob): Promise<Room> {
    const body = new FormData()
    body.append('file', picture, 'avatar.png')
    return requireRoom((await this.http.ocs('POST', V1 + path`/room/${token}/avatar`, { body })).data)
  }

  async setAvatarEmoji(token: string, emoji: string, color: string): Promise<Room> {
    const route = V1 + path`/room/${token}/avatar/emoji`
    return requireRoom((await this.http.ocs('POST', route, { body: { emoji, color } })).data)
  }

  async removeAvatar(token: string): Promise<Room> {
    return requireRoom((await this.http.ocs('DELETE', V1 + path`/room/${token}/avatar`)).data)
  }

  async deleteConversation(token: string): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/room/${token}`)
  }

  async clearHistory(token: string): Promise<void> {
    await this.http.ocs('DELETE', V1 + path`/chat/${token}`)
  }

  /** Conversations that somebody has opened for everybody, without the own ones. */
  async listedRooms(searchTerm: string, signal?: AbortSignal): Promise<Room[]> {
    const { data } = await this.http.ocs('GET', `${V4}/listed-room`, { query: { searchTerm }, signal })
    return parseRooms(data)
  }

  // --- tags, Talk 24

  async tags(): Promise<ConversationTag[]> {
    return parseTags((await this.http.ocs('GET', `${V4}/tags`)).data)
  }

  async createTag(name: string): Promise<ConversationTag | undefined> {
    return parseTags([(await this.http.ocs('POST', `${V4}/tags`, { body: { name } })).data])[0]
  }

  async renameTag(id: string, name: string): Promise<void> {
    await this.http.ocs('PUT', V4 + path`/tags/${id}`, { body: { name } })
  }

  async deleteTag(id: string): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/tags/${id}`)
  }

  // --- meetings

  /** Up to ten conversations with something in the calendar within the next seven days. */
  async meetings(): Promise<Meeting[]> {
    return parseMeetings((await this.http.ocs('GET', `${V4}/dashboard/events`)).data)
  }

  async scheduleMeeting(
    token: string,
    meeting: { calendarUri: string; start: number; end: number; title: string; description?: string },
  ): Promise<void> {
    await this.http.ocs('POST', V4 + path`/room/${token}/meeting`, { body: meeting })
  }

  /** The calendars that this person may write to, from CalDAV, the official way to ask for them. */
  async calendars(userId: string): Promise<Calendar[]> {
    const response = await this.http.raw(
      'PROPFIND',
      this.http.root + path`/remote.php/dav/calendars/${userId}/`,
      {
        headers: { Depth: '1', 'Content-Type': 'application/xml' },
        body: `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
  <d:prop><d:resourcetype/><d:displayname/><a:calendar-color/><c:supported-calendar-component-set/><d:current-user-privilege-set/></d:prop>
</d:propfind>`,
      },
    )
    if (!response.ok) throw new ApiError(response.status, 'Could not list calendars')
    return parseCalendars(await response.text())
  }

  async noteToSelf(): Promise<Room> {
    return requireRoom((await this.http.ocs('GET', `${V4}/room/note-to-self`)).data)
  }

  async addParticipant(token: string, newParticipant: string, source: string): Promise<void> {
    await this.http.ocs('POST', V4 + path`/room/${token}/participants`, { body: { newParticipant, source } })
  }

  async removeParticipant(token: string, attendeeId: number): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/room/${token}/attendees`, { query: { attendeeId } })
  }

  async setModerator(token: string, attendeeId: number, on: boolean): Promise<void> {
    const route = V4 + path`/room/${token}/moderators`
    if (on) await this.http.ocs('POST', route, { body: { attendeeId } })
    else await this.http.ocs('DELETE', route, { query: { attendeeId } })
  }

  async setAttendeePermissions(token: string, attendeeId: number, permissions: number): Promise<void> {
    await this.http.ocs('PUT', V4 + path`/room/${token}/attendees/permissions`, {
      body: { attendeeId, method: 'set', permissions },
    })
  }

  /** The mail of somebody who was invited by it. */
  async resendInvitation(token: string, attendeeId: number): Promise<void> {
    await this.http.ocs('POST', V4 + path`/room/${token}/participants/resend-invitations`, {
      body: { attendeeId },
    })
  }

  async bans(token: string): Promise<Ban[]> {
    const { data } = await this.http.ocs<Record<string, unknown>[]>('GET', V1 + path`/ban/${token}`)
    return (Array.isArray(data) ? data : []).map((item) => ({
      id: Number(item.id),
      displayName: text(item.bannedDisplayName),
      internalNote: text(item.internalNote),
      bannedTime: Number(item.bannedTime) || 0,
    }))
  }

  async ban(token: string, actorType: string, actorId: string, internalNote = ''): Promise<void> {
    await this.http.ocs('POST', V1 + path`/ban/${token}`, { body: { actorType, actorId, internalNote } })
  }

  async unban(token: string, id: number): Promise<void> {
    await this.http.ocs('DELETE', V1 + path`/ban/${token}/${id}`)
  }

  async participants(token: string): Promise<Participant[]> {
    const { data } = await this.http.ocs('GET', V4 + path`/room/${token}/participants`, {
      query: { includeStatus: true },
    })
    return parseParticipants(data)
  }

  async setFavorite(token: string, on: boolean): Promise<void> {
    await this.http.ocs(on ? 'POST' : 'DELETE', V4 + path`/room/${token}/favorite`)
  }

  async setArchived(token: string, on: boolean): Promise<void> {
    await this.http.ocs(on ? 'POST' : 'DELETE', V4 + path`/room/${token}/archive`)
  }

  async setNotificationLevel(token: string, level: number): Promise<void> {
    await this.http.ocs('POST', V4 + path`/room/${token}/notify`, { body: { level } })
  }

  async setCallNotifications(token: string, level: number): Promise<void> {
    await this.http.ocs('POST', V4 + path`/room/${token}/notify-calls`, { body: { level } })
  }

  async leaveConversation(token: string): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/room/${token}/participants/self`)
  }

  /** Creates the Talk session that chat presence, signaling and calls are bound to. */
  async joinRoom(token: string, force = true, password?: string): Promise<Room> {
    const { data } = await this.http.ocs('POST', V4 + path`/room/${token}/participants/active`, {
      body: { force, password },
    })
    return requireRoom(data)
  }

  async leaveRoom(token: string): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/room/${token}/participants/active`)
  }

  /** An inactive session receives notifications again although the conversation is open. */
  async setSessionState(token: string, state: number): Promise<void> {
    await this.http.ocs('PUT', V4 + path`/room/${token}/participants/state`, { body: { state } })
  }

  // --- chat

  private page(status: number, data: unknown, headers: Headers): ChatPage {
    const number = (name: string) => (headers.has(name) ? Number(headers.get(name)) : null)
    return {
      messages: status === 304 ? [] : parseMessages(data),
      lastGiven: number('X-Chat-Last-Given'),
      lastCommonRead: number('X-Chat-Last-Common-Read'),
    }
  }

  async history(
    token: string,
    options: {
      before?: number
      limit?: number
      includeLast?: boolean
      threadId?: number
      lastCommonRead?: number
    },
  ): Promise<ChatPage> {
    const { status, data, headers } = await this.http.ocs('GET', V1 + path`/chat/${token}`, {
      query: {
        lookIntoFuture: 0,
        limit: options.limit ?? 50,
        lastKnownMessageId: options.before,
        includeLastKnown: options.includeLast ?? false,
        lastCommonReadId: options.lastCommonRead ?? 0,
        setReadMarker: 0,
        threadId: options.threadId,
      },
    })
    return this.page(status, data, headers)
  }

  /** Long poll: resolves with an empty page when the server had nothing new. */
  async poll(
    token: string,
    options: {
      after: number
      lastCommonRead: number
      timeout?: number
      threadId?: number
      signal: AbortSignal
    },
  ): Promise<ChatPage> {
    const timeout = options.timeout ?? 30
    const { status, data, headers } = await this.http.ocs('GET', V1 + path`/chat/${token}`, {
      query: {
        lookIntoFuture: 1,
        limit: 100,
        lastKnownMessageId: options.after,
        lastCommonReadId: options.lastCommonRead,
        timeout,
        setReadMarker: 0,
        includeLastKnown: 0,
        markNotificationsAsRead: 0,
        threadId: options.threadId,
      },
      signal: options.signal,
      timeoutMs: (timeout + 15) * 1000,
    })
    return this.page(status, data, headers)
  }

  async context(token: string, messageId: number, limit = 25): Promise<ChatMessage[]> {
    const { data } = await this.http.ocs('GET', V1 + path`/chat/${token}/${messageId}/context`, {
      query: { limit },
    })
    return parseMessages(data)
  }

  async send(token: string, message: string, options: SendOptions): Promise<ChatMessage | null> {
    const body = { message, ...options, silent: options.silent ?? false }
    return parseMessage((await this.http.ocs('POST', V1 + path`/chat/${token}`, { body })).data)
  }

  async edit(token: string, id: number, message: string): Promise<ChatMessage | null> {
    return parseMessage(
      (await this.http.ocs('PUT', V1 + path`/chat/${token}/${id}`, { body: { message } })).data,
    )
  }

  async remove(token: string, id: number): Promise<ChatMessage | null> {
    return parseMessage((await this.http.ocs('DELETE', V1 + path`/chat/${token}/${id}`)).data)
  }

  async markRead(token: string, lastReadMessage?: number): Promise<void> {
    await this.http.ocs('POST', V1 + path`/chat/${token}/read`, { body: { lastReadMessage } })
  }

  async markUnread(token: string): Promise<void> {
    await this.http.ocs('DELETE', V1 + path`/chat/${token}/read`)
  }

  async setReaction(token: string, id: number, reaction: string, on: boolean): Promise<void> {
    const route = V1 + path`/reaction/${token}/${id}`
    if (on) await this.http.ocs('POST', route, { body: { reaction } })
    else await this.http.ocs('DELETE', route, { query: { reaction } })
  }

  /** Who has reacted, by emoji. */
  async reactions(token: string, id: number): Promise<Record<string, Reaction[]>> {
    const { data } = await this.http.ocs<Record<string, Reaction[]>>(
      'GET',
      V1 + path`/reaction/${token}/${id}`,
    )
    return Array.isArray(data) ? {} : data
  }

  async setPinned(token: string, id: number, on: boolean, until = 0): Promise<void> {
    await this.http.ocs(
      on ? 'POST' : 'DELETE',
      V1 + path`/chat/${token}/${id}/pin`,
      on ? { body: { pinUntil: until } } : {},
    )
  }

  /** Only for this person, everybody else still sees it. */
  async hidePinned(token: string, id: number): Promise<void> {
    await this.http.ocs('DELETE', V1 + path`/chat/${token}/${id}/pin/self`)
  }

  async threads(token: string): Promise<ThreadInfo[]> {
    const { data } = await this.http.ocs<ThreadInfo[]>('GET', V1 + path`/chat/${token}/threads/recent`)
    return Array.isArray(data) ? data : []
  }

  async followedThreads(): Promise<ThreadInfo[]> {
    const { data } = await this.http.ocs<ThreadInfo[]>('GET', `${V1}/chat/subscribed-threads`)
    return Array.isArray(data) ? data : []
  }

  async thread(token: string, id: number): Promise<ThreadInfo> {
    return (await this.http.ocs<ThreadInfo>('GET', V1 + path`/chat/${token}/threads/${id}`)).data
  }

  async renameThread(token: string, id: number, threadTitle: string): Promise<ThreadInfo> {
    const route = V1 + path`/chat/${token}/threads/${id}`
    return (await this.http.ocs<ThreadInfo>('PUT', route, { body: { threadTitle } })).data
  }

  async setThreadNotifications(token: string, id: number, level: number): Promise<void> {
    await this.http.ocs('POST', V1 + path`/chat/${token}/threads/${id}/notify`, { body: { level } })
  }

  // --- later: messages that the server sends, and reminders

  async scheduled(token: string): Promise<ScheduledMessage[]> {
    return parseScheduled((await this.http.ocs('GET', V1 + path`/chat/${token}/schedule`)).data)
  }

  async schedule(
    token: string,
    message: string,
    sendAt: number,
    options: { replyTo?: number; silent?: boolean; threadId?: number } = {},
  ): Promise<void> {
    await this.http.ocs('POST', V1 + path`/chat/${token}/schedule`, {
      body: { message, sendAt, ...options },
    })
  }

  async reschedule(token: string, item: ScheduledMessage): Promise<void> {
    await this.http.ocs('POST', V1 + path`/chat/${token}/schedule/${item.id}`, {
      body: { message: item.message, sendAt: item.sendAt, silent: item.silent },
    })
  }

  async unschedule(token: string, id: string): Promise<void> {
    await this.http.ocs('DELETE', V1 + path`/chat/${token}/schedule/${id}`)
  }

  async setReminder(token: string, id: number, timestamp: number): Promise<void> {
    await this.http.ocs('POST', V1 + path`/chat/${token}/${id}/reminder`, { body: { timestamp } })
  }

  async removeReminder(token: string, id: number): Promise<void> {
    await this.http.ocs('DELETE', V1 + path`/chat/${token}/${id}/reminder`)
  }

  async reminders(): Promise<Reminder[]> {
    return parseReminders((await this.http.ocs('GET', `${V1}/chat/upcoming-reminders`)).data)
  }

  // --- what was shared

  /** The newest few of every kind: "media", "file", "audio", "voice", "poll", "pinned" and so on. */
  async sharedOverview(token: string): Promise<Record<string, ChatMessage[]>> {
    const { data } = await this.http.ocs<Record<string, unknown>>(
      'GET',
      V1 + path`/chat/${token}/share/overview`,
      { query: { limit: 7 } },
    )
    return Object.fromEntries(
      Object.entries(data).map(([type, items]) => [type, sharedMessages(items)]),
    )
  }

  async shared(
    token: string,
    objectType: string,
    before = 0,
  ): Promise<{ messages: ChatMessage[]; lastGiven: number }> {
    const { data, headers } = await this.http.ocs('GET', V1 + path`/chat/${token}/share`, {
      query: { objectType, lastKnownMessageId: before, limit: 50 },
    })
    return {
      messages: sharedMessages(data),
      lastGiven: Number(headers.get('X-Chat-Last-Given') ?? 0),
    }
  }

  // --- polls

  async createPoll(
    token: string,
    poll: { question: string; options: string[]; resultMode: number; maxVotes: number; threadId?: number },
  ): Promise<Poll> {
    return requirePoll((await this.http.ocs('POST', V1 + path`/poll/${token}`, { body: poll })).data)
  }

  async poll(token: string, id: number | string): Promise<Poll> {
    return requirePoll((await this.http.ocs('GET', V1 + path`/poll/${token}/${id}`)).data)
  }

  async vote(token: string, id: number, optionIds: number[]): Promise<Poll> {
    const route = V1 + path`/poll/${token}/${id}`
    return requirePoll((await this.http.ocs('POST', route, { body: { optionIds } })).data)
  }

  async closePoll(token: string, id: number): Promise<Poll> {
    return requirePoll((await this.http.ocs('DELETE', V1 + path`/poll/${token}/${id}`)).data)
  }

  async mentions(token: string, search: string): Promise<MentionSuggestion[]> {
    const { data } = await this.http.ocs<MentionSuggestion[]>('GET', V1 + path`/chat/${token}/mentions`, {
      query: { search, limit: 8 },
    })
    return Array.isArray(data) ? data : []
  }

  /** Full text search of one conversation through the unified search provider of Talk. */
  async searchMessages(token: string, term: string): Promise<FoundMessage[]> {
    const { data } = await this.http.ocs('GET', '/search/providers/talk-message-current/search', {
      query: { term, limit: 25, conversation: token },
    })
    return parseFound(data, token)
  }

  /** The same for all conversations of this person. */
  async searchAllMessages(
    term: string,
    cursor?: string,
    signal?: AbortSignal,
  ): Promise<{ messages: FoundMessage[]; cursor: string }> {
    const { data } = await this.http.ocs<{ cursor?: unknown }>(
      'GET',
      '/search/providers/talk-message/search',
      { query: { term, limit: 15, cursor }, signal },
    )
    const messages = parseFound(data)
    // The server always hands out a next page, also behind the last one.
    const next = messages.length >= 15 && data.cursor != null ? String(data.cursor) : ''
    return { messages, cursor: next }
  }

  // --- contacts

  /**
   * Server side search. Visibility limits set by the administrator are applied by
   * Nextcloud; results are never enumerated or merged to work around them.
   */
  async searchContacts(
    search: string,
    token = 'new',
    signal?: AbortSignal,
    shareTypes: number[] = [ShareType.User],
  ): Promise<ContactSuggestion[]> {
    const { data } = await this.http.ocs<ContactSuggestion[]>('GET', '/core/autocomplete/get', {
      query: { search, itemType: 'call', itemId: token, shareTypes, limit: 20 },
      signal,
    })
    return Array.isArray(data) ? data.filter((item) => typeof item.id === 'string') : []
  }

  // --- calls

  async signalingSettings(token = ''): Promise<SignalingSettings> {
    const { data } = await this.http.ocs<SignalingSettings>('GET', `${V3}/signaling/settings`, {
      query: { token },
    })
    return data
  }

  async pullSignaling(token: string, signal: AbortSignal): Promise<{ type: string; data: unknown }[]> {
    const { data } = await this.http.ocs<{ type: string; data: unknown }[]>(
      'GET',
      V3 + path`/signaling/${token}`,
      {
        signal,
        timeoutMs: 60_000,
        retries: 0,
      },
    )
    return Array.isArray(data) ? data : []
  }

  async pushSignaling(token: string, messages: unknown[]): Promise<void> {
    await this.http.ocs('POST', V3 + path`/signaling/${token}`, {
      body: { messages: JSON.stringify(messages) },
    })
  }

  async joinCall(token: string, flags: number, silent = false, recordingConsent = false): Promise<void> {
    await this.http.ocs('POST', V4 + path`/call/${token}`, { body: { flags, silent, recordingConsent } })
  }

  /** Who is in the call. User ids only; guests are null. */
  async usersInCall(token: string): Promise<(string | null)[]> {
    const { data } = await this.http.ocs<{ actorType?: string; actorId?: string }[]>(
      'GET',
      V4 + path`/call/${token}`,
    )
    return Array.isArray(data)
      ? data.map((peer) => (peer.actorType === 'users' && peer.actorId ? peer.actorId : null))
      : []
  }

  /** Who has an entry in the conversation and is not in the call yet. */
  async ring(token: string, attendeeId: number): Promise<void> {
    await this.http.ocs('POST', V4 + path`/call/${token}/ring/${attendeeId}`)
  }

  /** Needs the recording server of Talk. Nothing is recorded in the browser. */
  async setRecording(token: string, status: number): Promise<void> {
    const route = V1 + path`/recording/${token}`
    if (status) await this.http.ocs('POST', route, { body: { status } })
    else await this.http.ocs('DELETE', route)
  }

  async updateCallFlags(token: string, flags: number): Promise<void> {
    await this.http.ocs('PUT', V4 + path`/call/${token}`, { body: { flags } })
  }

  async leaveCall(token: string, all = false): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/call/${token}`, { query: { all }, keepalive: true })
  }
}

/** A list or a map by message id, depending on the route and on PHP. */
function sharedMessages(data: unknown): ChatMessage[] {
  const items = data && typeof data === 'object' ? Object.values(data) : []
  return parseMessages(items).sort((a, b) => b.id - a.id)
}

const DAV = 'DAV:'
const CALDAV = 'urn:ietf:params:xml:ns:caldav'

/** Only calendars for events that this person may write to. */
export function parseCalendars(xml: string): Calendar[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  return [...doc.getElementsByTagNameNS(DAV, 'response')].flatMap((node) => {
    const all = (space: string, name: string) => [...node.getElementsByTagNameNS(space, name)]
    const events = all(CALDAV, 'comp').some((item) => item.getAttribute('name') === 'VEVENT')
    const writable = ['write', 'write-content', 'all'].some((name) => all(DAV, name).length > 0)
    const href = decodeURIComponent(all(DAV, 'href')[0]?.textContent ?? '')
    const uri = href.replace(/\/+$/, '').split('/').pop() ?? ''
    if (!uri || !events || !writable || !all(CALDAV, 'calendar').length) return []
    const color = all('http://apple.com/ns/ical/', 'calendar-color')[0]?.textContent ?? ''
    return [
      {
        uri,
        name: all(DAV, 'displayname')[0]?.textContent || uri,
        color: /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : '',
      },
    ]
  })
}
