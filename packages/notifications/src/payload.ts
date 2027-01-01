import type { PushPreferences } from './storage'

/** What apps/nextcloud-app/lib/Push sends, see docs/architecture/webpush.md. */
export const NOTIFICATION_KINDS = [
  'message',
  'mention',
  'reply',
  'reaction',
  'reminder',
  'call',
  'missed',
  'invitation',
  'other',
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

export interface NotificationEvent {
  kind: NotificationKind
  id: string
  room: string | null
  /** Missing when this device does not want previews. */
  title: string
  body: string
  /** Unix seconds of what happened, which can be earlier than the push. */
  at: number
  /** Unix seconds after which a call does not ring any more. */
  expires: number
}

export type PushEventData =
  | { kind: 'activation'; token: string }
  | { kind: 'test'; id: string }
  | { kind: 'close'; room: string }
  | { kind: 'notification'; event: NotificationEvent }
  | { kind: 'unknown' }

const SECRET = /^[0-9a-f]{32}$/
const ID = /^[0-9a-f]{16}$/
const ROOM = /^[a-z0-9]{4,30}$/i
/** Clocks of phones and servers differ a little. */
const CLOCK_TOLERANCE = 120

export function parsePush(raw: unknown): PushEventData {
  const unknown = { kind: 'unknown' } as const
  if (!raw || typeof raw !== 'object') return unknown
  const data = raw as Record<string, unknown>
  if (data.v !== 1) return unknown
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const room = ROOM.test(text(data.room)) ? text(data.room) : null
  if (data.t === 'activation') {
    return SECRET.test(text(data.token)) ? { kind: 'activation', token: text(data.token) } : unknown
  }
  if (data.t === 'close') return room ? { kind: 'close', room } : unknown
  const id = text(data.id)
  if (!ID.test(id)) return unknown
  if (data.t === 'test') return { kind: 'test', id }
  const kind = NOTIFICATION_KINDS.find((name) => name === data.t)
  if (!kind) return unknown
  return {
    kind: 'notification',
    event: {
      kind,
      id,
      room,
      title: text(data.title),
      body: text(data.body),
      at: Number(data.at) || 0,
      expires: Number(data.exp) || 0,
    },
  }
}

/** What this app keeps with a notification that it shows. */
export interface NotificationData {
  url?: string
  room?: string | null
  /** It rings, and is not a missed call. */
  call?: boolean
  /** Unix seconds */
  expires?: number
  /** Whom it is for. Somebody else can sign in to the same browser while it is still shown. */
  owner?: string
}
/** A ringing notification that the server could not take back, because the device was offline. */
export const isOver = (data: NotificationData | null | undefined, now = Date.now()): boolean =>
  data?.call === true && Boolean(data.expires) && now / 1000 > data.expires! + CLOCK_TOLERANCE

/** Path below the app base. Built from the checked token only, never from a pushed address. */
export function deepLink(event: NotificationEvent): string {
  if (!event.room) return 'app/chats'
  // The app then asks the server whether the call is still there.
  return `app/chat/${event.room}${event.kind === 'call' ? '?call=1' : ''}`
}

const TEXT = {
  en: {
    message: 'New message',
    mention: 'You were mentioned',
    reply: 'New reply',
    reaction: 'New reaction',
    reminder: 'Reminder',
    call: 'Incoming call',
    missed: 'Missed call',
    invitation: 'New conversation',
    other: 'New notification',
    activated: 'Notifications are on',
    update: 'Updated',
    test: 'Test notification',
    testBody: 'Push notifications reach this device.',
    open: 'Open',
    dismiss: 'Dismiss',
    read: 'Mark as read',
  },
  ru: {
    message: 'Новое сообщение',
    mention: 'Вас упомянули',
    reply: 'Новый ответ',
    reaction: 'Новая реакция',
    reminder: 'Напоминание',
    call: 'Входящий звонок',
    missed: 'Пропущенный звонок',
    invitation: 'Новая беседа',
    other: 'Новое уведомление',
    activated: 'Уведомления включены',
    update: 'Обновлено',
    test: 'Проверка уведомлений',
    testBody: 'Push-уведомления доходят до этого устройства.',
    open: 'Открыть',
    dismiss: 'Скрыть',
    read: 'Прочитано',
  },
} as const

/** The worker has no access to the translations of the page. */
export function texts(locale: string): (typeof TEXT)[keyof typeof TEXT] {
  return locale.startsWith('ru') ? TEXT.ru : TEXT.en
}

export interface NotificationView {
  title: string
  options: NotificationOptions & {
    renotify?: boolean
    timestamp?: number
    vibrate?: number[]
    actions?: { action: string; title: string }[]
  }
}

const READABLE: readonly NotificationKind[] = ['message', 'mention', 'reply']
const VIBRATION: Partial<Record<NotificationKind, number[]>> = {
  call: [500, 250, 500, 250, 500],
  mention: [180, 90, 180],
}

export function buildNotification(
  event: NotificationEvent,
  preferences: PushPreferences,
  now = Date.now(),
): NotificationView {
  const words = texts(preferences.locale)
  const late = event.kind === 'call' && event.expires > 0 && now / 1000 > event.expires + CLOCK_TOLERANCE
  const kind = late ? 'missed' : event.kind
  const rings = kind === 'call'
  // A late call gets the neutral text, since the pushed one says that somebody is calling now.
  const preview = preferences.preview && event.title !== '' && !late
  const vibrate = preferences.sound ? VIBRATION[kind] : undefined
  const about = rings || kind === 'missed' ? 'call' : 'chat'
  return {
    title: preview ? event.title : preferences.appName,
    options: {
      body: preview ? event.body || (rings || kind === 'missed' ? '' : words[kind]) : words[kind],
      tag: event.room && (preferences.group || about === 'call') ? `${about}:${event.room}` : event.id,
      renotify: true,
      silent: !preferences.sound,
      ...(vibrate ? { vibrate } : {}),
      // A path of this server. The page has stored it, and it is the icon of the organisation.
      ...(/^\/(?!\/)/.test(preferences.icon) ? { icon: preferences.icon } : {}),
      ...(event.at ? { timestamp: event.at * 1000 } : {}),
      requireInteraction: rings,
      data: {
        id: event.id,
        room: event.room,
        call: rings,
        expires: event.expires,
        owner: preferences.owner,
        url: deepLink(event),
      },
      ...(rings
        ? {
            actions: [
              { action: 'open', title: words.open },
              { action: 'dismiss', title: words.dismiss },
            ],
          }
        : preferences.markRead && event.room && READABLE.includes(kind)
          ? { actions: [{ action: 'read', title: words.read }] }
          : {}),
    },
  }
}
