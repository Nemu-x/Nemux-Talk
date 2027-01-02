import type { ContactSuggestion, Room } from '@nemux/shared'
import { type Invitation, NetworkError } from '@nemux/talk-api'
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { router } from '../router'
import { useCall } from './call'
import { useRooms } from './rooms'
import { useUi } from './ui'

export type CreateStep = 'start' | 'people' | 'details' | 'find' | 'meeting'
export type Access = 'closed' | 'link' | 'open'

export const personKey = (person: { id: string; source?: string }) =>
  `${person.source || 'users'}:${person.id}`
export const invitation = (person: ContactSuggestion): Invitation => ({
  id: person.id,
  source: person.source || 'users',
})

/** A name for a group that has none, made of the people in it. */
export function suggestedName(people: ContactSuggestion[]): string {
  const names = people.map((person) => person.label.trim().split(/\s+/)[0] ?? '').filter(Boolean)
  const rest = names.length - 3
  const shown = names.slice(0, 3).join(', ')
  return (rest > 0 ? t('create.nameRest', { names: shown, count: rest }) : shown).slice(0, 255)
}

/** The window for new conversations, which every page can open. */
export const useCreate = defineStore('create', () => {
  const step = ref<CreateStep | null>(null)
  const members = shallowRef<ContactSuggestion[]>([])
  const access = ref<Access>('closed')
  /** The one-to-one conversation that gets more people as a new group. */
  const from = ref('')
  const busy = ref(false)

  function open(
    next: CreateStep = 'start',
    options: { members?: ContactSuggestion[]; access?: Access; from?: string } = {},
  ) {
    members.value = options.members ?? []
    access.value = options.access ?? 'closed'
    from.value = options.from ?? ''
    step.value = next
  }
  const close = () => (step.value = null)
  function toggle(person: ContactSuggestion): void {
    const key = personKey(person)
    members.value = members.value.some((item) => personKey(item) === key)
      ? members.value.filter((item) => personKey(item) !== key)
      : [...members.value, person]
  }

  function show(room: Room, call?: 'audio' | 'video'): void {
    useRooms().upsert(room)
    close()
    void router.push({ name: 'chat', params: { token: room.token } })
    if (call) void useCall().prepare(room.token, call === 'video')
  }

  /** One at a time. A second click while the server works does nothing. */
  async function guarded<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (busy.value) return undefined
    busy.value = true
    try {
      return await action()
    } catch (error) {
      useUi().toast(errorText(error), 'error')
      return undefined
    } finally {
      busy.value = false
    }
  }

  /** The existing conversation with somebody, or a new one. */
  const talkTo = (person: { id: string }, call?: 'audio' | 'video') =>
    guarded(async () => {
      // Without an id the server would answer with the notes of this person.
      if (!person.id) throw new Error('A person without an id')
      const room = useRooms().findOneToOne(person.id) ?? (await services().api.createOneToOne(person.id))
      show(room, call)
    })

  /** Adds people one by one and offers to try again with exactly those who are missing. */
  async function add(room: Room, people: ContactSuggestion[]): Promise<void> {
    const missing: ContactSuggestion[] = []
    for (const person of people) {
      const { id, source } = invitation(person)
      await services()
        .api.addParticipant(room.token, id, source)
        .catch(() => missing.push(person))
    }
    report(room, missing)
  }
  function report(room: Room, missing: ContactSuggestion[]): void {
    if (!missing.length) return
    const names = missing.map((person) => person.label).join(', ')
    useUi().toast(t('contacts.partial', { names }), 'error', {
      label: t('common.retry'),
      run: () => add(room, missing),
    })
  }

  interface Details {
    name: string
    description?: string
    password?: string
    picture?: Blob | null
    emoji?: string
    avatarColor?: string
    lobby?: boolean
  }
  /** The group exists after this even when a picture or some of the people did not make it. */
  const createGroup = (details: Details) =>
    guarded(async (): Promise<Room | undefined> => {
      const { api } = services()
      const people = members.value
      let result
      try {
        result = await api.createConversation({
          name: details.name.trim() || suggestedName(people) || t('contacts.newGroup'),
          description: details.description?.trim(),
          password: details.password,
          isPublic: access.value === 'link',
          listable: access.value === 'open' ? 1 : undefined,
          lobby: details.lobby,
          emoji: details.picture ? undefined : details.emoji,
          avatarColor: details.avatarColor,
          participants: people.map(invitation),
          from: from.value || undefined,
        })
      } catch (error) {
        if (!(error instanceof NetworkError)) throw error
        // The server may have made it, only its answer is lost. Nobody wants it twice.
        void useRooms().refresh(true)
        useUi().toast(t('create.unconfirmed'), 'error')
        close()
        return undefined
      }
      let { room } = result
      if (details.picture) {
        room = await api.setAvatar(room.token, details.picture).catch((error) => {
          useUi().toast(t('create.noPicture', { reason: errorText(error) }), 'error')
          return room
        })
      }
      const missing = new Set(result.missing.map(personKey))
      report(
        room,
        people.filter((person) => missing.has(personKey(person))),
      )
      return room
    })

  return { step, members, access, from, busy, open, close, toggle, show, guarded, talkTo, add, createGroup }
})
