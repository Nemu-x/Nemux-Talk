/**
 * All sounds are made from tones in the browser, so there are no audio files with licences
 * to keep. Looping sounds belong to a call that rings and stop with it.
 */
export const SOUNDS = [
  'ringtone',
  'ringback',
  'connected',
  'ended',
  'failed',
  'joined',
  'left',
  'message',
] as const
export type SoundName = (typeof SOUNDS)[number]
export const RINGTONES = ['classic', 'soft', 'bright'] as const
export type Ringtone = (typeof RINGTONES)[number]

export interface SoundSettings {
  /** 0 to 1 */
  volume: number
  ringtone: Ringtone
  vibrate: boolean
  off: SoundName[]
}
export const defaultSounds: SoundSettings = { volume: 0.7, ringtone: 'classic', vibrate: true, off: [] }

/** Frequency in hertz, start and length in seconds, loudness relative to the volume. */
type Note = [frequency: number, start: number, length: number, gain?: number]
const RINGS: Record<Ringtone, Note[]> = {
  classic: [
    [523, 0, 0.3],
    [659, 0.32, 0.3],
    [784, 0.64, 0.45],
    [523, 1.2, 0.3],
    [659, 1.52, 0.3],
    [784, 1.84, 0.45],
  ],
  soft: [
    [392, 0, 0.9, 0.7],
    [494, 0.5, 0.9, 0.7],
    [587, 1, 1.1, 0.7],
  ],
  bright: [
    [880, 0, 0.12],
    [1109, 0.15, 0.12],
    [1319, 0.3, 0.2],
    [880, 0.8, 0.12],
    [1109, 0.95, 0.12],
    [1319, 1.1, 0.2],
  ],
}
const NOTES: Record<Exclude<SoundName, 'ringtone'>, Note[]> = {
  ringback: [[425, 0, 1, 0.5]],
  connected: [
    [587, 0, 0.12],
    [880, 0.13, 0.2],
  ],
  ended: [
    [587, 0, 0.16],
    [440, 0.17, 0.16],
    [330, 0.34, 0.28],
  ],
  failed: [
    [311, 0, 0.2],
    [233, 0.25, 0.4],
  ],
  joined: [[784, 0, 0.14, 0.6]],
  left: [[392, 0, 0.18, 0.6]],
  message: [
    [988, 0, 0.08, 0.5],
    [1319, 0.09, 0.14, 0.5],
  ],
}
const LOOP_MS: Partial<Record<SoundName, number>> = { ringtone: 3200, ringback: 4000 }
const VIBRATION = [500, 250, 500]
/** A finished context gives the audio hardware back to the system. */
const IDLE_MS = 4000

export class SoundPlayer {
  private context: AudioContext | null = null
  private looping = new Map<SoundName, { timer: ReturnType<typeof setInterval>; output: GainNode | null }>()
  private idle: ReturnType<typeof setTimeout> | undefined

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

  /** Plays once. "force" is for the test buttons, which also work for a sound that is off. */
  play(name: SoundName, force = false): void {
    if (!force && (!this.allowed() || this.settings().off.includes(name))) return
    void this.sound(name, null)
  }

  /** Repeats until stop(). Starting it twice does not double it. */
  loop(name: 'ringtone' | 'ringback', vibrate = false): void {
    if (this.looping.has(name) || !this.allowed()) return
    const silent = this.settings().off.includes(name)
    const shakes = vibrate && this.settings().vibrate && 'vibrate' in navigator
    if (silent && !shakes) return
    const entry = { timer: setInterval(() => tick(), LOOP_MS[name]), output: null as GainNode | null }
    const tick = () => {
      if (!silent) void this.sound(name, entry)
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
      entry.output?.disconnect()
      this.looping.delete(name)
      if (name === 'ringtone' && 'vibrate' in navigator) navigator.vibrate(0)
    }
    this.rest()
  }

  private async sound(name: SoundName, loop: { output: GainNode | null } | null): Promise<void> {
    if (typeof AudioContext === 'undefined') return
    const settings = this.settings()
    const notes = name === 'ringtone' ? RINGS[settings.ringtone] : NOTES[name]
    this.context ??= new AudioContext()
    const { context } = this
    clearTimeout(this.idle)
    if (context.state !== 'running') {
      // Without a gesture this stays pending, and an old sound must not come later.
      const asked = Date.now()
      await context.resume().catch(() => undefined)
      if (Date.now() - asked > 500 || String(context.state) !== 'running') return
    }
    if (loop && ![...this.looping.values()].includes(loop as never)) return
    const output = context.createGain()
    output.gain.value = Math.min(1, Math.max(0, settings.volume)) * 0.35
    output.connect(context.destination)
    if (loop) {
      loop.output?.disconnect()
      loop.output = output
    }
    const begin = context.currentTime + 0.02
    let end = 0
    for (const [frequency, start, length, gain = 1] of notes) {
      const oscillator = context.createOscillator()
      const envelope = context.createGain()
      oscillator.type = 'triangle'
      oscillator.frequency.value = frequency
      envelope.gain.setValueAtTime(0.0001, begin + start)
      envelope.gain.exponentialRampToValueAtTime(gain, begin + start + 0.02)
      envelope.gain.setValueAtTime(gain, begin + start + length * 0.6)
      envelope.gain.exponentialRampToValueAtTime(0.0001, begin + start + length)
      oscillator.connect(envelope).connect(output)
      oscillator.start(begin + start)
      oscillator.stop(begin + start + length)
      end = Math.max(end, start + length)
    }
    if (!loop) setTimeout(() => output.disconnect(), end * 1000 + 200)
    this.rest(end * 1000)
  }

  private rest(after = 0): void {
    clearTimeout(this.idle)
    if (this.looping.size) return
    this.idle = setTimeout(() => {
      if (!this.looping.size) void this.context?.suspend().catch(() => undefined)
    }, after + IDLE_MS)
  }
}
