import type { ContactSuggestion, Room } from '@nemux/shared'
import { RoomType } from '@nemux/shared'
import { t } from '../i18n'

const INTERNAL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Directories often have ids that say nothing. Without a name there is no name, and not an id. */
export const readableName = (name: string): string => {
  const clean = name.trim()
  return !clean || INTERNAL.test(clean) ? t('people.noName') : clean
}

/** People of the one-to-one conversations, favourites first, then the latest. */
export const recentPeople = (rooms: Room[]): ContactSuggestion[] =>
  rooms
    .filter((room) => room.type === RoomType.OneToOne && !room.isArchived && room.name)
    .map((room) => ({
      id: room.name,
      label: readableName(room.displayName),
      source: 'users',
      status: { status: room.status, message: room.statusMessage, icon: room.statusIcon },
    }))

/** What a hit of the search is, when it is not a person of this server. */
export function kindOf(person: ContactSuggestion): string {
  if (person.source === 'groups') return t('people.group')
  if (person.source === 'circles') return t('people.team')
  return person.source === 'emails' ? t('people.email') : ''
}
