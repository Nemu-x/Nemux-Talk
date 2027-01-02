import { Listable, ParticipantType, Permission, RoomType } from '@nemux/shared'
import { beforeAll, describe, expect, it } from 'vitest'
import { Client, NEXTCLOUD } from '../support/nextcloud'

/** What the client sends to manage conversations, against the real Talk. */
let alice: Client
let bob: Client
let carol: Client
const users = (...ids: string[]) => ids.map((id) => ({ id, source: 'users' }))
const names = async (client: Client, token: string) =>
  (await client.api.participants(token)).map((person) => person.actorId).sort()
const attendee = async (token: string, id: string) =>
  (await alice.api.participants(token)).find((person) => person.actorId === id)!

beforeAll(async () => {
  ;[alice, bob, carol] = await Promise.all(['alice', 'bob', 'carol'].map((name) => Client.login(name)))
})

describe('a new group', () => {
  it('has its people, name, description and access from the first moment', async () => {
    const { room, missing } = await alice.api.createConversation({
      name: 'Launch',
      description: 'What we do next',
      emoji: '🚀',
      avatarColor: '2f6bff',
      participants: users('bob', 'carol'),
    })
    expect(missing).toEqual([])
    expect(room).toMatchObject({
      type: RoomType.Group,
      displayName: 'Launch',
      description: 'What we do next',
      isCustomAvatar: true,
      listable: Listable.None,
    })
    expect(await names(alice, room.token)).toEqual(['alice', 'bob', 'carol'])
    expect((await bob.api.room(room.token)).participantType).toBe(ParticipantType.User)
  })

  it('exists without the people that the server does not know, and says who they are', async () => {
    const { room, missing } = await alice.api.createConversation({
      name: 'Partly',
      participants: users('bob', 'nobody-here'),
    })
    expect(missing).toEqual(users('nobody-here'))
    expect(await names(alice, room.token)).toEqual(['alice', 'bob'])
  })

  it('continues a talk of two without showing its messages to the new person', async () => {
    const direct = await alice.api.createOneToOne('bob')
    await alice.send(direct.token, 'Only for the two of us')
    const { room } = await alice.api.createConversation({
      name: 'Three of us',
      participants: users('bob', 'carol'),
      from: direct.token,
    })
    expect(room.token).not.toBe(direct.token)
    expect((await alice.api.room(direct.token)).type, 'the talk stays one').toBe(RoomType.OneToOne)
    await expect(carol.api.room(direct.token)).rejects.toMatchObject({ status: 404 })
    const page = await carol.api.history(room.token, { limit: 100, includeLast: true })
    expect(JSON.stringify(page.messages)).not.toContain('Only for the two of us')
  })
})

describe('managing a group', () => {
  it('is for moderators only', async () => {
    const { room } = await alice.api.createConversation({ name: 'Rules', participants: users('bob', 'carol') })
    const { token } = room
    await expect(bob.api.rename(token, 'Mine')).rejects.toMatchObject({ status: 403 })
    await expect(
      bob.api.removeParticipant(token, (await attendee(token, 'carol')).attendeeId),
    ).rejects.toMatchObject({ status: 403 })

    const { attendeeId } = await attendee(token, 'bob')
    await alice.api.setModerator(token, attendeeId, true)
    expect((await attendee(token, 'bob')).participantType).toBe(ParticipantType.Moderator)
    expect((await bob.api.rename(token, 'Ours')).displayName).toBe('Ours')
    await alice.api.setModerator(token, attendeeId, false)
    await expect(bob.api.rename(token, 'Mine')).rejects.toMatchObject({ status: 403 })
  })

  it('changes everything that the page offers', async () => {
    const { token } = await alice.api.createGroup('Everything')
    expect(await alice.api.setDescription(token, 'New')).toMatchObject({ description: 'New' })
    expect(await alice.api.setListable(token, Listable.Users)).toMatchObject({ listable: Listable.Users })
    expect(await alice.api.setReadOnly(token, true)).toMatchObject({ readOnly: 1 })
    expect(await alice.api.setReadOnly(token, false)).toMatchObject({ readOnly: 0 })
    const until = Math.floor(Date.now() / 1000) + 3600
    expect(await alice.api.setLobby(token, true, until)).toMatchObject({ lobbyState: 1, lobbyTimer: until })
    expect(await alice.api.setLobby(token, false)).toMatchObject({ lobbyState: 0 })
    expect(await alice.api.setMessageExpiration(token, 3600)).toMatchObject({ messageExpiration: 3600 })
    expect(await alice.api.setMentionPermissions(token, 1)).toMatchObject({ mentionPermissions: 1 })
    const rights = Permission.Custom | Permission.JoinCall | Permission.Chat
    expect(await alice.api.setDefaultPermissions(token, rights)).toMatchObject({ defaultPermissions: rights })
    expect(await alice.api.setImportant(token, true)).toMatchObject({ isImportant: true })
    expect(await alice.api.setSensitive(token, true)).toMatchObject({ isSensitive: true })
    expect(await alice.api.setAvatarEmoji(token, '🎉', 'aa3300')).toMatchObject({ isCustomAvatar: true })
    expect(await alice.api.removeAvatar(token)).toMatchObject({ isCustomAvatar: false })
  })

  it('opens it for guests, with a password and without', async () => {
    const { token } = await alice.api.createGroup('Open')
    expect(await alice.api.setPublic(token, true, 'correct horse battery')).toMatchObject({
      type: RoomType.Public,
      hasPassword: true,
    })
    expect(await alice.api.setPassword(token, '')).toMatchObject({ hasPassword: false })
    expect(await alice.api.setPublic(token, false)).toMatchObject({ type: RoomType.Group })
  })

  it('can be found and joined when it is listed, and not otherwise', async () => {
    const name = `Listed ${Date.now()}`
    const { room } = await alice.api.createConversation({ name, listable: Listable.Users })
    const found = await carol.api.listedRooms(name)
    expect(found.map((item) => item.token)).toEqual([room.token])
    await carol.api.joinRoom(room.token)
    expect(await names(alice, room.token)).toEqual(['alice', 'carol'])
    await carol.api.leaveRoom(room.token)
    await alice.api.setListable(room.token, Listable.None)
    expect(await bob.api.listedRooms(name)).toEqual([])
  })

  it('removes, bans and lets people back in', async () => {
    const { room } = await alice.api.createConversation({ name: 'Out', participants: users('bob', 'carol') })
    const { token } = room
    await alice.api.removeParticipant(token, (await attendee(token, 'carol')).attendeeId)
    await expect(carol.api.room(token)).rejects.toMatchObject({ status: 404 })
    await alice.api.ban(token, 'users', 'bob', 'test')
    await expect(bob.api.room(token)).rejects.toMatchObject({ status: 404 })
    const [ban] = await alice.api.bans(token)
    expect(ban).toMatchObject({ displayName: 'Bob Example', internalNote: 'test' })
    await alice.api.unban(token, ban!.id)
    await alice.api.addParticipant(token, 'bob', 'users')
    expect(await names(alice, token)).toEqual(['alice', 'bob'])
  })

  it('does not lose its last moderator, and is gone when it is deleted', async () => {
    const { room } = await alice.api.createConversation({ name: 'Leaving', participants: users('bob') })
    const { token } = room
    await expect(alice.api.leaveConversation(token)).rejects.toMatchObject({
      status: 400,
      data: { error: 'last-moderator' },
    })
    await bob.api.leaveConversation(token)
    expect(await names(alice, token)).toEqual(['alice'])
    await alice.api.deleteConversation(token)
    await expect(alice.api.room(token)).rejects.toMatchObject({ status: 404 })
  })
})

describe('messages with more than text', () => {
  it('asks, votes and closes a poll', async () => {
    const { room } = await alice.api.createConversation({ name: 'Poll', participants: users('bob') })
    const poll = await alice.api.createPoll(room.token, {
      question: 'When?',
      options: ['Monday', 'Friday'],
      resultMode: 0,
      maxVotes: 1,
    })
    expect((await bob.api.vote(room.token, poll.id, [1])).votedSelf).toEqual([1])
    const closed = await alice.api.closePoll(room.token, poll.id)
    expect(closed).toMatchObject({ status: 1, votes: { 1: 1 }, numVoters: 1 })
    const { messages } = await alice.api.shared(room.token, 'poll')
    expect(messages).toHaveLength(1)
  })

  it('sends later, reminds and pins', async () => {
    const { token } = await alice.api.createGroup('Later')
    const at = Math.floor(Date.now() / 1000) + 7200
    await alice.api.schedule(token, 'Good morning', at, { silent: true })
    const [waiting] = await alice.api.scheduled(token)
    expect(waiting).toMatchObject({ message: 'Good morning', sendAt: at, silent: true })
    await alice.api.reschedule(token, { ...waiting!, message: 'Good evening', sendAt: at + 60 })
    expect(await alice.api.scheduled(token)).toMatchObject([{ message: 'Good evening', sendAt: at + 60 }])
    await alice.api.unschedule(token, waiting!.id)
    expect(await alice.api.scheduled(token)).toEqual([])

    const message = await alice.send(token, 'Remember this')
    await alice.api.setReminder(token, message.id, at)
    const mine = (await alice.api.reminders()).filter((item) => item.token === token)
    expect(mine).toMatchObject([{ messageId: message.id, timestamp: at }])
    await alice.api.removeReminder(token, message.id)

    await alice.api.setPinned(token, message.id, true)
    expect(await alice.api.room(token)).toMatchObject({ lastPinnedId: message.id })
    await alice.api.hidePinned(token, message.id)
    expect(await alice.api.room(token)).toMatchObject({ hiddenPinnedId: message.id })
    await alice.api.setPinned(token, message.id, false)
  })

  it('starts, renames and follows a thread', async () => {
    const { token } = await alice.api.createGroup('Threads')
    const referenceId = crypto.randomUUID().replace(/-/g, '').repeat(2)
    const first = (await alice.api.send(token, 'Start', { referenceId, threadTitle: 'Topic' }))!
    expect((await alice.api.threads(token)).map((item) => item.thread.title)).toEqual(['Topic'])
    await alice.api.renameThread(token, first.id, 'Better')
    expect((await alice.api.thread(token, first.id)).thread.title).toBe('Better')
    await alice.api.setThreadNotifications(token, first.id, 1)
    const followed = await alice.api.followedThreads()
    expect(followed.map((item) => item.thread.id)).toContain(first.id)
  })

  it('finds a message in all conversations, but only in the own ones', async () => {
    const { token } = await alice.api.createGroup('Search')
    const word = `needle${Date.now()}`
    const message = await alice.send(token, `Here is a ${word}`)
    expect((await alice.api.searchAllMessages(word)).messages).toMatchObject([{ token, id: message.id }])
    expect(await alice.api.searchMessages(token, word)).toMatchObject([{ token, id: message.id }])
    expect((await carol.api.searchAllMessages(word)).messages).toEqual([])
  })

  it('says who has reacted', async () => {
    const { room } = await alice.api.createConversation({ name: 'React', participants: users('bob') })
    const { id } = await alice.send(room.token, 'Nice')
    await bob.api.setReaction(room.token, id, '🎉', true)
    expect(await alice.api.reactions(room.token, id)).toMatchObject({
      '🎉': [{ actorDisplayName: 'Bob Example' }],
    })
  })
})

describe('folders', () => {
  it.skipIf(NEXTCLOUD === '33')('belong to one person', async () => {
    const { room } = await alice.api.createConversation({ name: 'Sorted', participants: users('bob') })
    const tag = (await alice.api.createTag(`Work ${Date.now()}`))!
    expect(await alice.api.setTags(room.token, [tag.id])).toMatchObject({ tagIds: [tag.id] })
    expect((await bob.api.room(room.token)).tagIds).toEqual([])
    expect((await bob.api.tags()).map((item) => item.id)).not.toContain(tag.id)
    await alice.api.renameTag(tag.id, 'Renamed')
    expect((await alice.api.tags()).find((item) => item.id === tag.id)?.name).toBe('Renamed')
    await alice.api.deleteTag(tag.id)
    expect((await alice.api.room(room.token)).tagIds).toEqual([])
  })
})
