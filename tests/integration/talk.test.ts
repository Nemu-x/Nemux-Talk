import { ApiError } from '@nemux/talk-api'
import { beforeAll, describe, expect, it } from 'vitest'
import { Client, ORIGIN } from '../support/nextcloud'

let alice: Client
let bob: Client
let carol: Client

beforeAll(async () => {
  ;[alice, bob, carol] = await Promise.all([
    Client.login('alice'),
    Client.login('bob'),
    Client.login('carol'),
  ])
})

describe('session', () => {
  it('refuses a wrong password and requests without a session', async () => {
    await expect(Client.login('alice', 'wrong')).rejects.toThrow('failed')
    await expect(new Client().api.currentUser()).rejects.toMatchObject({ status: 401 })
  })

  it('knows the signed-in user and the server', async () => {
    expect(await alice.api.currentUser()).toEqual({ id: 'alice', displayName: 'Alice Example' })
    const { raw } = await alice.api.capabilities()
    expect(raw.version).toMatch(/^34\./)
    expect(raw.talk?.features).toContain('chat-v2')
    expect(raw.push).toBe(1)
  })

  it('refuses a cross-site request without the CSRF token', async () => {
    const response = await alice.fetch(`${ORIGIN}/ocs/v2.php/apps/nemux_talk/api/v1/push`)
    expect(response.status).toBe(412)
  })

  it('ends with signing out', async () => {
    const client = await Client.login('carol')
    await client.logout()
    const response = await client.fetch('/ocs/v2.php/cloud/user', {
      headers: { Accept: 'application/json', 'OCS-APIRequest': 'true' },
    })
    expect([response.status, (await response.text()).slice(0, 300)]).toEqual([401, expect.any(String)])
    await expect(client.api.currentUser()).rejects.toMatchObject({ status: 401 })
  })
})

describe('conversations', () => {
  it('delivers, edits, reacts to, answers and deletes messages', async () => {
    const room = await alice.api.createOneToOne('bob')
    const last = await alice.send(room.token, 'Before')
    await bob.api.markRead(room.token, last.id)
    const sent = await alice.send(room.token, 'Hello **Bob**')
    const unread = (await bob.api.rooms()).rooms.find((item) => item.token === room.token)
    expect(unread).toMatchObject({ unreadMessages: 1, lastMessage: { message: 'Hello **Bob**' } })

    const answer = await bob.send(room.token, 'Hello Alice', sent.id)
    expect(answer.parent).toMatchObject({ id: sent.id })
    await bob.api.setReaction(room.token, sent.id, '👍', true)
    await alice.api.edit(room.token, sent.id, 'Hello again')
    const page = await bob.api.history(room.token, { limit: 20, includeLast: true })
    expect(page.messages.find((item) => item.id === sent.id)).toMatchObject({
      message: 'Hello again',
      reactions: { '👍': 1 },
    })
    await alice.api.remove(room.token, sent.id)
    const after = await bob.api.history(room.token, { limit: 20, includeLast: true })
    expect(after.messages.find((item) => item.id === sent.id)?.deleted).toBe(true)
  })

  it('hides a conversation from everybody else', async () => {
    const room = await alice.api.createGroup('Private group')
    await expect(carol.api.room(room.token)).rejects.toMatchObject({ status: 404 })
    await expect(carol.send(room.token, 'x')).rejects.toBeInstanceOf(ApiError)
  })

  it('finds people through the server', async () => {
    const found = await alice.api.searchContacts('Car')
    expect(found.map((item) => item.id)).toContain('carol')
    expect(found.map((item) => item.id)).not.toContain('bob')
  })

  it('provides what calls need', async () => {
    const room = await alice.api.createOneToOne('bob')
    const settings = await alice.api.signalingSettings(room.token)
    expect(settings).toMatchObject({ signalingMode: 'internal', stunservers: expect.any(Array) })
  })
})
