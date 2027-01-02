import type { Room } from '@nemux/shared'
import { ApiError, NetworkError, parseRooms } from '@nemux/talk-api'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type Services, setServices } from '../../apps/web/src/lib/services'
import { suggestedName, useCreate } from '../../apps/web/src/stores/create'
import { useRooms } from '../../apps/web/src/stores/rooms'
import { useUi } from '../../apps/web/src/stores/ui'

const push = vi.hoisted(() => vi.fn())
vi.mock('../../apps/web/src/router', () => ({ router: { push } }))
vi.mock('../../apps/web/src/stores/call', () => ({ useCall: () => ({ prepare: vi.fn() }) }))

const room = (token: string, extra: object = {}): Room =>
  parseRooms([{ id: 1, token, type: 2, name: token, displayName: token, ...extra }])[0]!
const person = (id: string, label: string, source = 'users') => ({ id, label, source })
const bob = person('bob', 'Bob Example')
const carol = person('carol', 'Carol Example')
const team = person('team1', 'Design', 'circles')

const api = {
  rooms: vi.fn(),
  createOneToOne: vi.fn(),
  createConversation: vi.fn(),
  addParticipant: vi.fn(),
  setAvatar: vi.fn(),
}

beforeEach(() => {
  setActivePinia(createPinia())
  push.mockReset()
  for (const mock of Object.values(api)) mock.mockReset().mockResolvedValue(undefined)
  api.rooms.mockResolvedValue({ rooms: [], modifiedBefore: 1 })
  setServices({ api, user: { id: 'alice' } } as unknown as Services)
})

describe('a new group', () => {
  it('invites exactly the people who were chosen', async () => {
    const create = useCreate()
    create.open('people')
    for (const one of [bob, carol, team, carol]) create.toggle(one)
    api.createConversation.mockResolvedValue({ room: room('group123'), missing: [] })
    expect(await create.createGroup({ name: '  Launch ' })).toMatchObject({ token: 'group123' })
    expect(api.createConversation.mock.calls[0]![0]).toMatchObject({
      name: 'Launch',
      isPublic: false,
      participants: [
        { id: 'bob', source: 'users' },
        { id: 'team1', source: 'circles' },
      ],
    })
    expect(useUi().toasts).toEqual([])
  })

  it('is made once, also after two clicks', async () => {
    const create = useCreate()
    create.open('details', { members: [bob] })
    let finish = (_: unknown) => undefined as void
    api.createConversation.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const first = create.createGroup({ name: 'Launch' })
    expect(await create.createGroup({ name: 'Launch' })).toBeUndefined()
    finish({ room: room('group123'), missing: [] })
    expect(await first).toMatchObject({ token: 'group123' })
    expect(api.createConversation).toHaveBeenCalledTimes(1)
  })

  it('stays when somebody is missing, and only the missing are tried again', async () => {
    const create = useCreate()
    create.open('details', { members: [bob, carol] })
    api.createConversation.mockResolvedValue({
      room: room('group123'),
      missing: [{ id: 'carol', source: 'users' }],
    })
    expect(await create.createGroup({ name: 'Launch' })).toBeDefined()
    const toast = useUi().toasts[0]!
    expect(toast.text).toContain('Carol Example')
    expect(toast.text).not.toContain('Bob Example')
    await toast.action!.run()
    expect(api.addParticipant.mock.calls).toEqual([['group123', 'carol', 'users']])
  })

  it('is not made again when only the answer was lost', async () => {
    const create = useCreate()
    create.open('details', { members: [bob] })
    api.createConversation.mockRejectedValue(new NetworkError('offline'))
    expect(await create.createGroup({ name: 'Launch' })).toBeUndefined()
    expect(create.step).toBeNull()
    expect(api.createConversation).toHaveBeenCalledTimes(1)
    expect(api.rooms, 'looks whether the group is there').toHaveBeenCalled()
    expect(useUi().toasts).toHaveLength(1)
  })

  it('keeps the window and the people when the server refuses', async () => {
    const create = useCreate()
    create.open('details', { members: [bob] })
    api.createConversation.mockRejectedValue(new ApiError(403, 'no'))
    expect(await create.createGroup({ name: 'Launch' })).toBeUndefined()
    expect(create.step).toBe('details')
    expect(create.members).toEqual([bob])
    expect(create.busy).toBe(false)
  })

  it('exists without its picture', async () => {
    const create = useCreate()
    create.open('details', { members: [bob] })
    api.createConversation.mockResolvedValue({ room: room('group123'), missing: [] })
    api.setAvatar.mockRejectedValue(new ApiError(400, 'too big'))
    const made = await create.createGroup({ name: 'Launch', picture: new Blob(['x']) })
    expect(made).toMatchObject({ token: 'group123' })
    expect(useUi().toasts).toHaveLength(1)
  })

  it('does not take the people of the last one', () => {
    const create = useCreate()
    create.open('people', { members: [bob], from: 'abcd1234', access: 'link' })
    create.close()
    create.open('people')
    expect([create.members, create.from, create.access]).toEqual([[], '', 'closed'])
  })
})

describe('the suggested name', () => {
  it('is made of first names, and counts the rest', () => {
    expect(suggestedName([bob, carol])).toBe('Bob, Carol')
    const many = suggestedName([bob, carol, person('d', 'Dan'), person('e', 'Eve'), person('f', 'Finn')])
    expect(many).toContain('Bob, Carol, Dan')
    expect(many).toContain('2')
    expect(many).not.toContain('Eve')
  })
})

describe('talking to one person', () => {
  it('uses the conversation that exists', async () => {
    useRooms().upsert(room('old12345', { type: 1, name: 'bob' }))
    await useCreate().talkTo(bob)
    expect(api.createOneToOne).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith({ name: 'chat', params: { token: 'old12345' } })
  })

  it('never asks the server for a person without an id, which would be the own notes', async () => {
    await useCreate().talkTo({ id: '' })
    expect(api.createOneToOne).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(useUi().toasts).toHaveLength(1)
  })
})
