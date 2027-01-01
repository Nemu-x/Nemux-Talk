import type {
  ChatMessage,
  ContactSuggestion,
  MentionSuggestion,
  Participant,
  Room,
  SignalingSettings,
  ThreadInfo,
} from '@nemux/shared'
import { Capabilities, parseCapabilities } from './capabilities'
import { ApiError, type OcsClient, path } from './http'
import { parseMessage, parseMessages, parseParticipants, parseRoom, parseRooms } from './validate'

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
    const body = { roomType: isPublic ? 3 : 2, roomName }
    return requireRoom((await this.http.ocs('POST', `${V4}/room`, { body })).data)
  }

  async noteToSelf(): Promise<Room> {
    return requireRoom((await this.http.ocs('GET', `${V4}/room/note-to-self`)).data)
  }

  async addParticipant(token: string, newParticipant: string, source: string): Promise<void> {
    await this.http.ocs('POST', V4 + path`/room/${token}/participants`, { body: { newParticipant, source } })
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
  async joinRoom(token: string, force = true): Promise<Room> {
    const { data } = await this.http.ocs('POST', V4 + path`/room/${token}/participants/active`, {
      body: { force },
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

  async setPinned(token: string, id: number, on: boolean): Promise<void> {
    await this.http.ocs(
      on ? 'POST' : 'DELETE',
      V1 + path`/chat/${token}/${id}/pin`,
      on ? { body: { pinUntil: 0 } } : {},
    )
  }

  async threads(token: string): Promise<ThreadInfo[]> {
    const { data } = await this.http.ocs<ThreadInfo[]>('GET', V1 + path`/chat/${token}/threads/recent`)
    return Array.isArray(data) ? data : []
  }

  async mentions(token: string, search: string): Promise<MentionSuggestion[]> {
    const { data } = await this.http.ocs<MentionSuggestion[]>('GET', V1 + path`/chat/${token}/mentions`, {
      query: { search, limit: 8 },
    })
    return Array.isArray(data) ? data : []
  }

  /** Full text search of one conversation through the unified search provider of Talk. */
  async searchMessages(
    token: string,
    term: string,
  ): Promise<{ id: number; title: string; subline: string }[]> {
    const { data } = await this.http.ocs<{ entries?: unknown }>(
      'GET',
      '/search/providers/talk-message-current/search',
      { query: { term, limit: 25, conversation: token } },
    )
    const entries = Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : []
    return entries.flatMap((entry) => {
      const id = Number((entry.attributes as Record<string, string> | undefined)?.messageId)
      return Number.isFinite(id)
        ? [{ id, title: String(entry.title ?? ''), subline: String(entry.subline ?? '') }]
        : []
    })
  }

  // --- contacts

  /**
   * Server side search. Visibility limits set by the administrator are applied by
   * Nextcloud; results are never enumerated or merged to work around them.
   */
  async searchContacts(search: string, token = 'new', signal?: AbortSignal): Promise<ContactSuggestion[]> {
    const { data } = await this.http.ocs<ContactSuggestion[]>('GET', '/core/autocomplete/get', {
      query: { search, itemType: 'call', itemId: token, shareTypes: [0], limit: 20 },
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

  async updateCallFlags(token: string, flags: number): Promise<void> {
    await this.http.ocs('PUT', V4 + path`/call/${token}`, { body: { flags } })
  }

  async leaveCall(token: string, all = false): Promise<void> {
    await this.http.ocs('DELETE', V4 + path`/call/${token}`, { query: { all }, keepalive: true })
  }
}
