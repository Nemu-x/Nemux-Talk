import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defaultSounds, SoundPlayer, type SoundSettings } from '../../apps/web/src/lib/sounds'

let played: number
let state: string
let settings: SoundSettings
let allowed: boolean
let player: SoundPlayer

const parameter = () => ({
  value: 0,
  setValueAtTime: () => undefined,
  exponentialRampToValueAtTime: () => undefined,
})
const node = () => ({
  gain: parameter(),
  frequency: parameter(),
  connect: (target: unknown) => target,
  disconnect: () => undefined,
  start: () => void played++,
  stop: () => undefined,
})
class FakeContext {
  currentTime = 0
  destination = {}
  get state() {
    return state
  }
  createGain = node
  createOscillator = node
  resume = async () => undefined
  suspend = async () => undefined
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  Object.assign(navigator, { vibrate: vi.fn() })
  played = 0
  state = 'running'
  allowed = true
  settings = { ...defaultSounds, off: [] }
  player = new SoundPlayer(
    () => settings,
    () => allowed,
  )
})
afterEach(() => {
  player.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('repeats the ringtone only until it is stopped', async () => {
  player.loop('ringtone', true)
  player.loop('ringtone', true)
  await vi.advanceTimersByTimeAsync(0)
  const once = played
  expect(once, 'starting it twice does not double it').toBe(6)
  await vi.advanceTimersByTimeAsync(3200)
  expect(played).toBe(2 * once)
  player.stop('ringtone')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(played).toBe(2 * once)
  expect(player.active).toEqual([])
  expect(navigator.vibrate).toHaveBeenLastCalledWith(0)
})

it('respects the switches and do not disturb', async () => {
  settings.off = ['ended', 'ringtone']
  player.play('ended')
  player.loop('ringtone')
  allowed = false
  player.play('message')
  player.loop('ringback')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(played).toBe(0)
  player.play('ended', true)
  await vi.advanceTimersByTimeAsync(0)
  expect(played, 'the test button always works').toBeGreaterThan(0)
})

it('stays quiet when the browser wants a gesture first', async () => {
  state = 'suspended'
  player.play('connected')
  await vi.advanceTimersByTimeAsync(1000)
  state = 'running'
  await vi.advanceTimersByTimeAsync(1000)
  expect(played, 'an old sound does not come later').toBe(0)
})
