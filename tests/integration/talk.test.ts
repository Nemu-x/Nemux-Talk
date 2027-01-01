import { ApiError } from '@nemux/talk-api'
import { beforeAll, describe, expect, it } from 'vitest'
import { Client, NEXTCLOUD, ORIGIN } from '../support/nextcloud'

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
    expect(raw.version).toMatch(new RegExp(`^${NEXTCLOUD}\\.`))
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

  /** What the button in a notification sends. The session of the browser decides, never the sender. */
  it('marks as read only for the person who asks, and never for another site', async () => {
    const room = await alice.api.createOneToOne('bob')
    await alice.send(room.token, 'Unread')
    const unread = async () => (await bob.api.room(room.token)).unreadMessages
    const waiting = await unread()
    expect(waiting).toBeGreaterThan(0)
    const read = (client: Client, headers: Record<string, string>) =>
      client.fetch(`/ocs/v2.php/apps/spreed/api/v1/chat/${room.token}/read`, { method: 'POST', headers })
    const own = { 'OCS-APIRequest': 'true', Accept: 'application/json' }
    // A form or a picture on another page cannot send this header.
    expect((await read(bob, { Accept: 'application/json' })).status, 'without the header').toBe(412)
    // Talk takes them for a guest, and a guest does not see this conversation.
    expect((await read(new Client(), own)).status, 'signed out').toBe(404)
    expect((await read(carol, own)).status, 'not in the conversation').toBe(404)
    expect((await read(alice, own)).status, 'the other person').toBe(200)
    expect(await unread(), 'nothing of this was for Bob').toBe(waiting)
    expect((await read(bob, own)).status).toBe(200)
    expect(await unread()).toBe(0)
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
