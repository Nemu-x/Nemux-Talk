import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defaultSounds,
  LOOP_SECONDS,
  PROFILES,
  render,
  SAMPLE_RATE,
  SoundPlayer,
  type SoundSettings,
  SOUNDS,
} from '../../apps/web/src/lib/sounds'

let played: number
let state: string
let settings: SoundSettings
let allowed: boolean
let player: SoundPlayer

let stopped: number
let volume: number
const node = () => ({
  gain: {
    get value() {
      return volume
    },
    set value(next: number) {
      volume = next
    },
    setTargetAtTime: () => undefined,
  },
  buffer: null,
  connect: (target: unknown) => target,
  disconnect: () => undefined,
  start: () => void played++,
  stop: () => void stopped++,
})
class FakeContext {
  currentTime = 0
  destination = {}
  get state() {
    return state
  }
  createGain = node
  createBufferSource = node
  createBuffer = (_channels: number, length: number) => ({ length, copyToChannel: () => undefined })
  resume = async () => undefined
  suspend = async () => undefined
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  Object.assign(navigator, { vibrate: vi.fn() })
  played = stopped = volume = 0
  state = 'running'
  allowed = true
  settings = structuredClone(defaultSounds)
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
  expect(played, 'starting it twice does not double it').toBe(1)
  expect(volume).toBe(0.8)
  await vi.advanceTimersByTimeAsync(LOOP_SECONDS.ringtone * 1000)
  expect(played).toBe(2)
  player.stop('ringtone')
  expect(stopped, 'also the part that plays right now').toBe(2)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(played).toBe(2)
  expect(player.active).toEqual([])
  expect(navigator.vibrate).toHaveBeenLastCalledWith(0)
})

it('respects the switches, and the preview always works', async () => {
  settings.off = ['ended', 'ringtone']
  player.play('ended')
  player.loop('ringtone')
  allowed = false
  player.play('message')
  player.loop('ringback')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(played).toBe(0)
  player.preview('ended')
  await vi.advanceTimersByTimeAsync(0)
  expect(played).toBe(1)
  player.stopPreview()
  expect(stopped).toBe(1)
})

it('goes quiet when it is muted while it rings', async () => {
  player.loop('ringtone')
  await vi.advanceTimersByTimeAsync(0)
  settings.muted = true
  await vi.advanceTimersByTimeAsync(20_000)
  expect(played).toBe(1)
  player.play('message')
  await vi.advanceTimersByTimeAsync(0)
  expect(played).toBe(1)
})

it('only vibrates with the silent profile', async () => {
  settings.profile = 'silent'
  player.loop('ringtone', true)
  player.play('message')
  player.preview('message')
  await vi.advanceTimersByTimeAsync(0)
  expect(played).toBe(0)
  expect(navigator.vibrate).toHaveBeenCalledWith([500, 250, 500])
})

it('makes one sound out of many messages', async () => {
  for (let index = 0; index < 20; index++) player.play('message')
  await vi.advanceTimersByTimeAsync(0)
  expect(played).toBe(1)
  await vi.advanceTimersByTimeAsync(2000)
  player.play('message')
  await vi.advanceTimersByTimeAsync(0)
  expect(played).toBe(2)
})

it('stays quiet when the browser wants a gesture first', async () => {
  state = 'suspended'
  player.play('connected')
  await vi.advanceTimersByTimeAsync(1000)
  state = 'running'
  await vi.advanceTimersByTimeAsync(1000)
  expect(played, 'an old sound does not come later').toBe(0)
})

describe('the sounds themselves', () => {
  const audible = PROFILES.filter((name) => name !== 'silent')
  it.each(audible)('%s has all of them, without clipping and without clicks', (profile) => {
    const seen = new Set<string>()
    for (const name of SOUNDS) {
      const samples = render(profile, name)
      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      expect(peak, name).toBeGreaterThan(0.05)
      expect(peak, name).toBeLessThan(0.95)
      expect(Math.abs(samples[0]!), name).toBeLessThan(0.02)
      expect(Math.abs(samples.at(-1)!), name).toBeLessThan(0.02)
      const seconds = samples.length / SAMPLE_RATE
      expect(seconds, name).toBeLessThanOrEqual(name.startsWith('ring') ? 4 : 2)
      seen.add(samples.slice(0, 8000).join())
    }
    expect(seen.size, 'every event can be told apart').toBe(SOUNDS.length)
  })
})
