import { createHash } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, PASSWORD, runPushJob, shell, sql } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'

/** A big group and a server with many registered devices. All of it is made up. */
const MEMBERS = 200
const DEVICES = 10_000
const ROOMS = 300

let receiver: PushReceiver
let alice: Client
const devices: Device[] = []

function addDevices(rows: [string, Device][]): void {
  for (let index = 0; index < rows.length; index += 200) {
    const values = rows.slice(index, index + 200).map(([uid, { endpoint, keys }]) => {
      const hash = createHash('sha256').update(endpoint).digest('hex')
      return `('${uid}','${endpoint}','${hash}','${keys.p256dh}','${keys.auth}','x',0,1,1,1,${Math.floor(Date.now() / 1000)})`
    })
    sql(
      `INSERT INTO oc_nemux_push_subs (uid,endpoint,endpoint_hash,p256dh,auth,device,token_id,active,previews,calls,seen) VALUES ${values.join()}`,
    )
  }
}

beforeAll(async () => {
  receiver = await new PushReceiver().start()
  alice = await Client.login('alice')
  shell(
    `su -s /bin/sh www-data -c 'php occ group:add crowd && export OC_PASS=${PASSWORD} && seq ${MEMBERS} | xargs -P 6 -I% php occ user:add -q --password-from-env --group crowd member%'`,
  )
  for (let index = 1; index <= MEMBERS; index++) devices.push(receiver.device())
  addDevices(devices.map((device, index) => [`member${index + 1}`, device]))
  // People who are not concerned. One key for all, nothing may ever be sent to them.
  const other = receiver.device()
  addDevices(
    Array.from({ length: DEVICES }, (_, index) => [
      `stranger${index}`,
      { endpoint: `${other.endpoint}${index}`, keys: other.keys } as Device,
    ]),
  )
}, 300_000)
afterAll(() => receiver.stop())

it(`reaches ${MEMBERS} members exactly once, without holding up the sender`, async () => {
  const { token } = await alice.api.createGroup('Crowd')
  await alice.api.addParticipant(token, 'crowd', 'groups')
  const start = performance.now()
  await alice.send(token, 'Hello everybody')
  const answer = performance.now() - start
  console.log(`answer to the sender: ${answer.toFixed(0)} ms`)
  expect(answer).toBeLessThan(5000)

  // The group itself has already caused an invitation.
  const messages = (device: Device) => device.received.filter((push) => push.payload.t === 'message')
  const arrived = () => devices.filter((device) => messages(device).length > 0).length
  await expect.poll(() => Number(arrived() > 0), { timeout: 20_000 }).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 5000))
  console.log(`sent within the request: ${arrived()} of ${MEMBERS}`)
  await runPushJob()
  await expect.poll(arrived, { timeout: 30_000 }).toBe(MEMBERS)
  const times = devices.map((device) => messages(device)[0]!.at).sort((a, b) => a - b)
  console.log(`all of them, first to last: ${times.at(-1)! - times[0]!} ms`)
  await runPushJob()
  expect(devices.filter((device) => messages(device).length !== 1)).toHaveLength(0)
  expect(receiver.problems).toEqual([])
  expect(sql('SELECT count(*) FROM oc_nemux_push_queue')).toBe('0')
})

it(`lists ${ROOMS} conversations`, async () => {
  for (let index = 0; index < ROOMS; index += 10) {
    await Promise.all(Array.from({ length: 10 }, (_, item) => alice.api.createGroup(`Room ${index + item}`)))
  }
  const start = performance.now()
  const { rooms } = await alice.api.rooms()
  console.log(`first load of the list: ${(performance.now() - start).toFixed(0)} ms`)
  expect(rooms.length).toBeGreaterThanOrEqual(ROOMS)
  expect(performance.now() - start).toBeLessThan(5000)
})
