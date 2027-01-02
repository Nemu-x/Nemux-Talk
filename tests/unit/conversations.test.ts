import { RoomType } from '@nemux/shared'
import {
  parseCalendars,
  parseFound,
  parseMeetings,
  parsePoll,
  parseRooms,
  parseScheduled,
  parseTags,
} from '@nemux/talk-api'
import { describe, expect, it } from 'vitest'
import { tokenOf } from '../../apps/web/src/lib/calls'
import { linksIn } from '../../apps/web/src/lib/files'
import { readableName, recentPeople } from '../../apps/web/src/lib/people'
import { fromLocalInput, laterTimes, toLocalInput } from '../../apps/web/src/lib/time'
import { filterRooms } from '../../apps/web/src/stores/rooms'

const rooms = (...items: object[]) =>
  parseRooms(items.map((item, id) => ({ id, type: 2, token: `room${id}`, ...item })))

describe('the list', () => {
  const all = rooms(
    { displayName: 'Plans', tagIds: ['7'] },
    { displayName: 'Old', tagIds: ['7'], isArchived: true },
    { displayName: 'Bob', type: 1 },
  )
  it('shows a folder without what is archived', () => {
    expect(filterRooms(all, 'tag:7', '').map((room) => room.displayName)).toEqual(['Plans'])
    expect(filterRooms(all, 'tag:8', '')).toEqual([])
  })
  it('finds a conversation in every folder', () => {
    expect(filterRooms(all, 'tag:8', 'bo').map((room) => room.displayName)).toEqual(['Bob'])
  })
})

describe('people', () => {
  it('never shows an id of a directory as a name', () => {
    const id = '00000000-1111-2222-3333-444444444444'
    expect(readableName(id)).not.toContain('0000')
    expect(readableName(' Bob Example ')).toBe('Bob Example')
  })
  it('takes the recent ones from conversations with one person', () => {
    const list = recentPeople(
      rooms(
        { type: RoomType.OneToOne, name: 'bob', displayName: 'Bob' },
        { type: RoomType.OneToOne, name: 'dan', displayName: 'Dan', isArchived: true },
        { name: 'Group' },
      ),
    )
    expect(list.map((person) => person.id)).toEqual(['bob'])
  })
})

describe('a link to a conversation', () => {
  const origin = 'https://cloud.example.com'
  it.each([
    ['abcd1234', 'abcd1234'],
    [' https://cloud.example.com/call/abcd1234 ', 'abcd1234'],
    ['https://cloud.example.com/index.php/call/abcd1234#message_5', 'abcd1234'],
    ['https://cloud.example.com/apps/nemux_talk/app/chat/abcd1234', 'abcd1234'],
    ['https://other.example.com/call/abcd1234', null],
    ['javascript:alert(1)', null],
    ['https://cloud.example.com/call/../settings', null],
    ['', null],
  ])('reads %s', (link, token) => expect(tokenOf(link, origin)).toBe(token))
})

describe('times', () => {
  it('offers what is still to come, each once', () => {
    const names = (date: Date) => laterTimes(date).map((item) => item.name)
    // Wednesday
    expect(names(new Date(2026, 0, 7, 12))).toEqual(['today', 'tomorrow', 'monday'])
    expect(names(new Date(2026, 0, 7, 20))).toEqual(['tomorrow', 'monday'])
    // Tomorrow is Monday.
    expect(names(new Date(2026, 0, 11, 12))).toEqual(['today', 'tomorrow'])
    const monday = laterTimes(new Date(2026, 0, 12, 12)).find((item) => item.name === 'monday')!
    expect(new Date(monday.at * 1000)).toEqual(new Date(2026, 0, 19, 9))
  })
  it('keeps a time through its field', () => {
    const time = new Date(2026, 5, 1, 14, 30).getTime() / 1000
    expect(toLocalInput(time)).toBe('2026-06-01T14:30')
    expect(fromLocalInput(toLocalInput(time))).toBe(time)
    expect(fromLocalInput('')).toBe(0)
  })
})

describe('answers of the server', () => {
  it('leaves out what has no address', () => {
    expect(parseMeetings([{ eventName: 'x', start: 5 }, null, { roomToken: 'a', start: 0 }])).toEqual([])
    expect(
      parseMeetings([
        { roomToken: 'b', start: 9 },
        { roomToken: 'a', start: 5 },
      ]).map((item) => item.token),
    ).toEqual(['a', 'b'])
    expect(parseTags([{ name: 'x' }, { id: 3, name: 'y', type: 'custom' }]).map((tag) => tag.id)).toEqual([
      '3',
    ])
    expect(parseScheduled('nonsense')).toEqual([])
  })
  it('counts the votes of a poll', () => {
    const poll = parsePoll({ id: 1, options: ['a', 'b'], votes: { 'option-1': 2 }, numVoters: 2 })!
    expect(poll.votes).toEqual({ 1: 2 })
    expect(parsePoll({ id: 1, votes: [] })!.votes).toEqual({})
    expect(parsePoll([])).toBeNull()
  })
  it('reads the hits of the search', () => {
    const entries = [
      { title: 'Bob', subline: 'Hi', attributes: { conversation: 'a', messageId: '5', timestamp: '9' } },
      { title: 'File', attributes: {} },
    ]
    expect(parseFound({ entries })).toMatchObject([{ token: 'a', id: 5, timestamp: 9 }])
  })
  it('only offers calendars for events that may be changed', () => {
    const calendar = (uri: string, component: string, privilege: string) => `<d:response>
      <d:href>/remote.php/dav/calendars/alice/${uri}/</d:href><d:propstat><d:prop>
      <d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>${uri}</d:displayname>
      <c:supported-calendar-component-set><c:comp name="${component}"/></c:supported-calendar-component-set>
      <d:current-user-privilege-set><d:privilege><d:${privilege}/></d:privilege></d:current-user-privilege-set>
      </d:prop></d:propstat></d:response>`
    const xml = `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
      ${calendar('personal', 'VEVENT', 'write')}${calendar('tasks', 'VTODO', 'write')}
      ${calendar('shared', 'VEVENT', 'read')}</d:multistatus>`
    expect(parseCalendars(xml).map((item) => item.uri)).toEqual(['personal'])
  })
})

describe('links in a text', () => {
  it('finds each once, without the full stop behind it', () => {
    expect(linksIn('See https://example.com/a. And (https://example.com/a) or ftp://x')).toEqual([
      'https://example.com/a',
    ])
  })
})
