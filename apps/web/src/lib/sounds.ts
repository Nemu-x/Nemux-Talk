import { LOOP_SECONDS, type Profile, PROFILES, render, SAMPLE_RATE, type SoundName, SOUNDS } from './synth'

export { LOOP_SECONDS, type Profile, PROFILES, render, SAMPLE_RATE, type SoundName, SOUNDS }

/** Each group has its own volume: a ringtone has to reach another room, a message does not. */
export const VOLUMES = ['ringtone', 'messages', 'calls'] as const
export type VolumeName = (typeof VOLUMES)[number]
export const volumeOf = (name: SoundName): VolumeName =>
  name === 'ringtone' ? 'ringtone' : name === 'message' || name === 'mention' ? 'messages' : 'calls'

export interface SoundSettings {
  profile: Profile
  /** 0 to 1 */
  volumes: Record<VolumeName, number>
  muted: boolean
  vibrate: boolean
  off: SoundName[]
}
export const defaultSounds: SoundSettings = {
  profile: 'nemux',
  volumes: { ringtone: 0.8, messages: 0.5, calls: 0.5 },
  muted: false,
  vibrate: true,
  off: [],
}

/** Settings of this version, of alpha 2 (one volume and a ringtone), or anything else. */
export function readSounds(raw: unknown): SoundSettings {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const volumes = (stored.volumes ?? {}) as Record<string, unknown>
  const volume = (name: VolumeName) => {
    const value = volumes[name] ?? stored.volume
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.min(1, Math.max(0, value))
      : defaultSounds.volumes[name]
  }
  const before: Profile = stored.ringtone === 'soft' ? 'soft' : defaultSounds.profile
  return {
    profile: PROFILES.find((name) => name === stored.profile) ?? before,
    volumes: { ringtone: volume('ringtone'), messages: volume('messages'), calls: volume('calls') },
    muted: stored.muted === true,
    vibrate: stored.vibrate !== false,
    off: SOUNDS.filter((name) => Array.isArray(stored.off) && stored.off.includes(name)),
  }
}

const VIBRATION = [500, 250, 500]
/** A finished context gives the audio hardware back to the system. */
const IDLE_MS = 4000
/** Several messages at once are one sound. */
const REPEAT_MS = 1200
const FADE = 0.04

interface Playing {
  source: AudioBufferSourceNode
  output: GainNode
}
interface Loop {
  timer: ReturnType<typeof setInterval>
  playing: Playing | null
}

/** Looping sounds belong to a call that rings and stop with it. Of the others, one plays at a time. */
export class SoundPlayer {
  private context: AudioContext | null = null
  private looping = new Map<SoundName, Loop>()
  private single: Playing | null = null
  private lastPlayed = { name: '', at: 0 }
  private idle: ReturnType<typeof setTimeout> | undefined
  private buffers = new Map<string, AudioBuffer>()

  constructor(
    private readonly settings: () => SoundSettings,
    private readonly allowed: () => boolean = () => true,
  ) {}

  get active(): SoundName[] {
    return [...this.looping.keys()]
  }

  /**
   * Browsers keep quiet until the page was used once. A call that is ringing by then
   * becomes audible with the first touch.
   */
  watchGestures(target: EventTarget = document): void {
    const unlock = () => {
      if (this.looping.size) void this.context?.resume().catch(() => undefined)
    }
    for (const type of ['pointerdown', 'keydown']) target.addEventListener(type, unlock, { passive: true })
  }

  private audible(name: SoundName): boolean {
    const { muted, off, profile } = this.settings()
    return this.allowed() && !muted && profile !== 'silent' && !off.includes(name)
  }

  play(name: SoundName): void {
    if (!this.audible(name)) return
    const now = Date.now()
    if (this.lastPlayed.name === name && now - this.lastPlayed.at < REPEAT_MS) return
    this.lastPlayed = { name, at: now }
    void this.sound(name, null)
  }

  /** For the settings: once, also when the sound is switched off. Nothing but this device hears it. */
  preview(name: SoundName): void {
    if (this.settings().profile !== 'silent') void this.sound(name, null)
  }
  stopPreview(): void {
    this.end(this.single)
    this.single = null
    this.rest()
  }

  /** Repeats until stop(). Starting it twice does not double it. */
  loop(name: 'ringtone' | 'ringback', vibrate = false): void {
    if (this.looping.has(name) || !this.allowed()) return
    const sounds = this.audible(name)
    const shakes = vibrate && this.settings().vibrate && 'vibrate' in navigator
    if (!sounds && !shakes) return
    const entry: Loop = { timer: setInterval(() => tick(), LOOP_SECONDS[name] * 1000), playing: null }
    const tick = () => {
      // Somebody can mute the app while it rings.
      if (this.audible(name)) void this.sound(name, entry)
      else this.end(entry.playing)
      if (shakes) navigator.vibrate(VIBRATION)
    }
    this.looping.set(name, entry)
    tick()
  }

  stop(...names: SoundName[]): void {
    for (const name of names.length ? names : this.active) {
      const entry = this.looping.get(name)
      if (!entry) continue
      clearInterval(entry.timer)
      this.end(entry.playing)
      this.looping.delete(name)
      if (name === 'ringtone' && 'vibrate' in navigator) navigator.vibrate(0)
    }
    this.rest()
  }

  private end(playing: Playing | null): void {
    if (!playing || !this.context) return
    const { currentTime } = this.context
    playing.output.gain.setTargetAtTime(0, currentTime, FADE / 3)
    playing.source.stop(currentTime + FADE)
  }

  private buffer(context: AudioContext, name: SoundName): AudioBuffer | null {
    const { profile } = this.settings()
    if (profile === 'silent') return null
    const key = `${profile} ${name}`
    let buffer = this.buffers.get(key)
    if (!buffer) {
      // A change of the profile makes the old sounds useless.
      for (const old of this.buffers.keys()) if (!old.startsWith(`${profile} `)) this.buffers.delete(old)
      const samples = render(profile, name)
      buffer = context.createBuffer(1, samples.length, SAMPLE_RATE)
      buffer.copyToChannel(samples, 0)
      this.buffers.set(key, buffer)
    }
    return buffer
  }

  private async sound(name: SoundName, loop: Loop | null): Promise<void> {
    if (typeof AudioContext === 'undefined') return
    this.context ??= new AudioContext()
    const { context } = this
    clearTimeout(this.idle)
    if (context.state !== 'running') {
      // Without a gesture this stays pending, and an old sound must not come later.
      const asked = Date.now()
      await context.resume().catch(() => undefined)
      if (Date.now() - asked > 500 || String(context.state) !== 'running') return
    }
    if (loop && this.looping.get(name) !== loop) return
    const buffer = this.buffer(context, name)
    if (!buffer) return
    this.end(loop ? loop.playing : this.single)
    const output = context.createGain()
    output.gain.value = this.settings().volumes[volumeOf(name)]
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(output).connect(context.destination)
    const playing = { source, output }
    if (loop) loop.playing = playing
    else this.single = playing
    source.onended = () => {
      output.disconnect()
      if (this.single === playing) this.single = null
    }
    source.start()
    this.rest((buffer.length / SAMPLE_RATE) * 1000)
  }

  private rest(after = 0): void {
    clearTimeout(this.idle)
    if (this.looping.size) return
    this.idle = setTimeout(() => {
      if (!this.looping.size) void this.context?.suspend().catch(() => undefined)
    }, after + IDLE_MS)
  }
}
