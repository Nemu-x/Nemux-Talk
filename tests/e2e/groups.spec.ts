import { expect, type Page, test } from '@playwright/test'
import { overflow, paleTexts, signIn } from '../support/browser'
import { Client, NEXTCLOUD } from '../support/nextcloud'

/** From an empty page to a group with settings and back, in every browser engine and on phones. */
let alice: Client
let bob: Client

test.beforeAll(async () => {
  ;[alice, bob] = await Promise.all([Client.login('alice'), Client.login('bob')])
  // Somebody has to be in the list, and Talk shows a new conversation with its first message.
  await alice.send((await alice.api.createOneToOne('bob')).token, 'Hello')
})

const create = (page: Page) => page.getByTestId('create')
const openCreate = (page: Page, isMobile: boolean) =>
  page.getByTestId(isMobile ? 'new-conversation-phone' : 'new-conversation').click()
async function choose(page: Page, name: string): Promise<void> {
  await create(page).getByTestId('people-search').fill(name)
  const person = create(page).getByTestId('contact').filter({ hasText: name })
  await person.click()
  await expect(person).toHaveAttribute('aria-checked', 'true')
}
async function startGroup(page: Page, isMobile: boolean, ...people: string[]): Promise<void> {
  await openCreate(page, isMobile)
  await create(page).getByTestId('new-group').click()
  for (const name of people) await choose(page, name)
  await create(page).getByTestId('create-next').click()
}
const named = async (client: Client, name: string) =>
  (await client.api.rooms()).rooms.filter((room) => room.displayName === name)
const fits = async (page: Page, place: string) => {
  expect(await overflow(page), `${place} is too wide`).toBeLessThanOrEqual(0)
  expect(await paleTexts(page), place).toEqual([])
}

test('creates a group, writes, manages it and goes back', async ({ page, isMobile }, { project }) => {
  test.slow()
  const shot = (name: string) =>
    page.screenshot({ path: `build/screenshots/group-${name}-${project.name}.png` })
  const name = `Launch ${project.name} ${Date.now()}`
  await signIn(page, 'alice')
  await expect(page.getByTestId('room').first()).toBeVisible()
  await shot('list')
  await openCreate(page, isMobile)
  await fits(page, 'start')
  await shot('start')
  await create(page).getByTestId('new-group').click()
  await choose(page, 'Bob Example')
  await choose(page, 'Carol Example')
  await expect(create(page).getByTestId('chosen').getByRole('button')).toHaveCount(2)
  await fits(page, 'people')
  await shot('people')
  await create(page).getByTestId('create-next').click()
  await expect(create(page).getByTestId('group-name')).toHaveAttribute('placeholder', 'Bob, Carol')
  await create(page).getByTestId('group-name').fill(name)
  await create(page).getByTestId('create-more').click()
  await fits(page, 'details')
  await shot('details')
  await create(page).getByTestId('create-group').click()

  await expect(page.getByTestId('chat-title')).toHaveText(name)
  await expect(create(page)).toHaveCount(0)
  await page.getByTestId('composer').fill('Welcome!')
  await page.getByTestId('send').click()
  await expect(page.getByTestId('message').filter({ hasText: 'Welcome!' })).toHaveCount(1)
  const [room] = await named(bob, name)
  expect(room, 'Bob is in it').toBeDefined()

  await page.getByTestId('chat-title').click()
  const info = page.getByTestId('room-info')
  await expect(info.getByTestId('participant')).toHaveCount(3)
  await fits(page, 'participants')
  await shot('info')
  // Carol leaves the group by a decision of the moderator, after a question.
  const carol = info.getByTestId('participant').filter({ hasText: 'Carol Example' })
  await carol.getByTestId('participant-menu').click()
  await page.getByTestId('remove-participant').click()
  await expect(page.getByTestId('question')).toContainText('Carol Example')
  await page.getByTestId('confirm').click()
  await expect(info.getByTestId('participant')).toHaveCount(2)
  const member = info.getByTestId('participant').filter({ hasText: 'Bob Example' })
  await member.getByTestId('participant-menu').click()
  await page.getByTestId('toggle-moderator').click()
  await expect(member).toContainText('Moderator')

  await info.getByTestId('info-manage').click()
  await fits(page, 'management')
  await shot('manage')
  await info.getByTestId('manage-name').fill(`${name} 2`)
  await info.getByTestId('manage-save').click()
  await expect.poll(async () => (await alice.api.room(room!.token)).displayName).toBe(`${name} 2`)
  await info.getByTestId('manage-readonly').click()
  await expect.poll(async () => (await alice.api.room(room!.token)).readOnly).toBe(1)
  await info.getByTestId('manage-readonly').click()
  await expect.poll(async () => (await alice.api.room(room!.token)).readOnly).toBe(0)

  await info.getByTestId('info-people').click()
  await info.getByTestId('notification-level').selectOption('3')
  await expect.poll(async () => (await alice.api.room(room!.token)).notificationLevel).toBe(3)

  await info.getByTestId('leave-conversation').click()
  await page.getByTestId('confirm').click()
  await expect(page).toHaveURL(/\/app\/chats$/)
  await expect(page.getByTestId('room').filter({ hasText: name })).toHaveCount(0)
  await expect(alice.api.room(room!.token)).rejects.toMatchObject({ status: 404 })
  expect(await named(bob, `${name} 2`), 'the group goes on without her').toHaveLength(1)
})

test('makes one group of two clicks, and keeps it when somebody is missing', async ({ page, isMobile }) => {
  const name = `Partly ${Date.now()}`
  await signIn(page, 'alice')
  // Carol is deleted between being chosen and being invited, as far as this page can tell.
  let requests = 0
  await page.route(/\/apps\/spreed\/api\/v4\/room(\?|$)/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    requests++
    const body = route.request().postDataJSON() as { participants: { users: string[] } }
    body.participants.users = body.participants.users.map((id) => (id === 'carol' ? 'nobody' : id))
    const response = await route.fetch({ postData: JSON.stringify(body) })
    const text = (await response.text()).replace('"nobody"', '"carol"')
    await route.fulfill({ response, body: text })
  })
  await startGroup(page, isMobile, 'Bob Example', 'Carol Example')
  await create(page).getByTestId('group-name').fill(name)
  await create(page).getByTestId('create-group').dblclick()
  await expect(page.getByTestId('chat-title')).toHaveText(name)
  expect(requests).toBe(1)
  const rooms = await named(alice, name)
  expect(rooms).toHaveLength(1)
  const people = async () =>
    (await alice.api.participants(rooms[0]!.token)).map((person) => person.actorId).sort()
  expect(await people()).toEqual(['alice', 'bob'])
  await expect(page.getByText(/Carol Example/).first()).toBeVisible()
  await page.getByTestId('toast-action').click()
  await expect.poll(people).toEqual(['alice', 'bob', 'carol'])
})

test('tells when the network is gone, and keeps what was typed', async ({ page, context, isMobile }) => {
  await signIn(page, 'alice')
  await startGroup(page, isMobile, 'Bob Example')
  await create(page).getByTestId('group-name').fill('Not now')
  // Back leads to the people, and forward again to the same name.
  await page.goBack()
  await expect(create(page).getByTestId('chosen')).toContainText('Bob Example')
  await create(page).getByTestId('create-next').click()
  await expect(create(page).getByTestId('group-name')).toHaveValue('Not now')
  await context.setOffline(true)
  await create(page).getByTestId('create-group').click()
  await expect(page.locator('.toast').first()).toBeVisible()
  await context.setOffline(false)
  expect(await named(alice, 'Not now')).toEqual([])
})

test('makes a group out of a talk of two, and the talk stays', async ({ page, isMobile }) => {
  const direct = await alice.api.createOneToOne('bob')
  await signIn(page, 'alice', `app/chat/${direct.token}`)
  await page.getByTestId('chat-title').click()
  await page.getByTestId('add-people').click()
  await choose(page, 'Carol Example')
  await create(page).getByTestId('create-next').click()
  await create(page).getByTestId('create-group').click()
  await expect(page).not.toHaveURL(new RegExp(direct.token))
  await expect(page.getByTestId('chat-title')).toContainText('Carol')
  await expect(page.getByText('Hello', { exact: true })).toHaveCount(0)
  expect((await alice.api.room(direct.token)).type).toBe(1)
  expect(isMobile || (await page.getByTestId('room').count()) > 1).toBe(true)
})

test('finds a conversation that is open for everybody, and joins only then', async ({ page, isMobile }) => {
  const name = `Everybody ${Date.now()}`
  const { room } = await bob.api.createConversation({ name, listable: 1 })
  await signIn(page, 'alice')
  await openCreate(page, isMobile)
  await create(page).getByTestId('find-open').click()
  const entry = create(page).getByRole('listitem').filter({ hasText: name })
  await expect(entry).toBeVisible()
  expect(await bob.api.participants(room.token)).toHaveLength(1)
  await entry.getByTestId('join-open').click()
  await expect(page.getByTestId('chat-title')).toHaveText(name)
  await expect.poll(async () => (await bob.api.participants(room.token)).length).toBe(2)
})

test('offers no management to people who are no moderators', async ({ page }) => {
  const { room } = await bob.api.createConversation({
    name: 'Of Bob',
    participants: [{ id: 'alice', source: 'users' }],
  })
  await signIn(page, 'alice', `app/chat/${room.token}?info=1`)
  const info = page.getByTestId('room-info')
  await expect(info.getByTestId('participant')).toHaveCount(2)
  await expect(info.getByTestId('info-manage')).toHaveCount(0)
  await expect(info.getByTestId('add-people')).toHaveCount(0)
  await info.getByTestId('participant').filter({ hasText: 'Bob' }).getByTestId('participant-menu').click()
  await expect(page.getByTestId('pop-menu')).toBeVisible()
  await expect(page.getByTestId('remove-participant')).toHaveCount(0)
})

test('sorts conversations with the menu of the list', async ({ page }) => {
  const { token } = await alice.api.createGroup(`Sorted ${Date.now()}`)
  await alice.send(token, 'x')
  await signIn(page, 'alice')
  const entry = page.getByTestId('room').filter({ hasText: 'Sorted' }).first()
  await entry.click({ button: 'right' })
  await page.getByTestId('room-favorite').click()
  await expect.poll(async () => (await alice.api.room(token)).isFavorite).toBe(true)
  await expect(page.getByTestId('pop-menu')).toHaveCount(0)
  await alice.api.setFavorite(token, false)
  if (NEXTCLOUD === '33') return
  await entry.click({ button: 'right' })
  await page.getByTestId('room-tags').click()
  const label = `Tag ${Date.now()}`
  await page.getByTestId('new-tag').fill(label)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await alice.api.room(token)).tagIds.length).toBe(1)
  for (const tag of await alice.api.tags()) if (tag.name === label) await alice.api.deleteTag(tag.id)
})

test('searches conversations, people and messages in one place', async ({ page }) => {
  const word = `marker${Date.now()}`
  const { token } = await alice.api.createOneToOne('bob')
  const { id } = await alice.send(token, `The ${word} is here`)
  await signIn(page, 'alice')
  await page.getByTestId('chats-search').fill(word)
  await page.getByTestId('found-message').filter({ hasText: word }).click()
  await expect(page).toHaveURL(new RegExp(`/app/chat/${token}`))
  await expect(page.getByTestId('message').filter({ hasText: word })).toBeInViewport()
  expect(id).toBeGreaterThan(0)
})

test('opens a conversation by its link', async ({ page }) => {
  const { token } = await alice.api.createOneToOne('bob')
  await signIn(page, 'alice', 'app/calls')
  await fits(page, 'calls')
  await page.getByTestId('join-link').click()
  await page.getByTestId('link-field').fill(new URL(`/call/${token}`, page.url()).href)
  await page.getByTestId('link-field').press('Enter')
  await expect(page).toHaveURL(new RegExp(`/app/chat/${token}$`))
})
