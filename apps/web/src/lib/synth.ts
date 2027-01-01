/**
 * The sounds of Nemux Talk, written for it from scratch: short melodies, played by small
 * instruments that are calculated here. There are no recordings and no audio files, so there
 * is nothing to download and no licence of anybody else. See docs/sounds.md.
 */
export const SOUNDS = [
  'ringtone',
  'ringback',
  'message',
  'mention',
  'connected',
  'ended',
  'joined',
  'left',
  'reconnecting',
  'failed',
] as const
export type SoundName = (typeof SOUNDS)[number]

export const PROFILES = ['nemux', 'minimal', 'classic', 'professional', 'soft', 'silent'] as const
export type Profile = (typeof PROFILES)[number]
type Audible = Exclude<Profile, 'silent'>

/** Enough for these instruments, and half of the work of the usual 48,000. */
export const SAMPLE_RATE = 32_000

/** MIDI number of the note (69 is A4), start in seconds, loudness. */
type Note = [pitch: number, start: number, gain?: number]

interface Instrument {
  /** Multiple of the pitch, loudness, seconds until it has faded to a third. */
  partials: [ratio: number, gain: number, decay: number][]
  /** Seconds until the full loudness. Nothing starts with a click. */
  attack: number
  /** Echoes of a small room, 0 to 1. */
  room: number
}

const INSTRUMENTS = {
  /** A wooden bar with a soft mallet, and a little glass above it. */
  mallet: {
    partials: [
      [1, 1, 0.34],
      [2, 0.16, 0.22],
      [3.93, 0.2, 0.07],
      [6.1, 0.05, 0.03],
    ],
    attack: 0.004,
    room: 0.3,
  },
  /** Nearly a pure tone. */
  drop: {
    partials: [
      [1, 1, 0.14],
      [2, 0.08, 0.06],
    ],
    attack: 0.008,
    room: 0.12,
  },
  /** The two small bells of an old telephone, without their sharp edge. */
  bell: {
    partials: [
      [1, 1, 0.5],
      [2.02, 0.45, 0.34],
      [3.01, 0.22, 0.2],
      [4.17, 0.1, 0.1],
    ],
    attack: 0.003,
    room: 0.18,
  },
  /** An electric piano, played quietly. */
  keys: {
    partials: [
      [1, 1, 0.42],
      [2, 0.28, 0.24],
      [3, 0.07, 0.12],
      [7, 0.04, 0.03],
    ],
    attack: 0.006,
    room: 0.16,
  },
  /** Comes and goes slowly, like a breath. */
  air: {
    partials: [
      [1, 1, 0.75],
      [1.004, 0.6, 0.75],
      [2, 0.14, 0.4],
    ],
    attack: 0.07,
    room: 0.42,
  },
} satisfies Record<string, Instrument>

/** Two bells in quick turns, as a telephone does it. */
const trill = (from: number, until: number): Note[] =>
  Array.from({ length: Math.round((until - from) / 0.055) }, (_, index): Note => {
    const swell = Math.min(1, 0.55 + index * 0.08)
    return [index % 2 ? 83 : 79, from + index * 0.055, 0.5 * swell]
  })

interface Sounds {
  instrument: Instrument
  /** Relative to the other profiles, because a bell sounds louder than a drop. */
  level: number
  notes: Record<SoundName, Note[]>
}

const SETS: Record<Audible, Sounds> = {
  nemux: {
    instrument: INSTRUMENTS.mallet,
    level: 0.85,
    notes: {
      // D major with an open end: it asks, and the break gives time to answer.
      ringtone: [
        [62, 0, 0.5],
        [74, 0, 0.9],
        [78, 0.2, 0.75],
        [81, 0.4, 0.85],
        [76, 0.6, 0.7],
        [57, 0.8, 0.45],
        [79, 0.8, 0.8],
        [78, 1, 0.7],
        [74, 1.2, 0.85],
        [59, 1.6, 0.45],
        [74, 1.6, 0.8],
        [78, 1.8, 0.7],
        [83, 2, 0.85],
        [81, 2.2, 0.7],
        [78, 2.4, 0.75],
      ],
      ringback: [
        [66, 0, 0.5],
        [69, 0.22, 0.45],
      ],
      message: [
        [78, 0, 0.6],
        [85, 0.09, 0.75],
      ],
      mention: [
        [78, 0, 0.6],
        [85, 0.09, 0.7],
        [90, 0.18, 0.8],
      ],
      connected: [
        [69, 0, 0.6],
        [74, 0.1, 0.7],
        [81, 0.2, 0.8],
      ],
      ended: [
        [78, 0, 0.7],
        [74, 0.13, 0.65],
        [66, 0.26, 0.6],
      ],
      joined: [
        [74, 0, 0.5],
        [78, 0.08, 0.5],
      ],
      left: [
        [78, 0, 0.45],
        [71, 0.08, 0.45],
      ],
      reconnecting: [
        [71, 0, 0.5],
        [71, 0.2, 0.4],
      ],
      failed: [
        [66, 0, 0.7],
        [65, 0.18, 0.65],
        [61, 0.36, 0.7],
      ],
    },
  },
  minimal: {
    instrument: INSTRUMENTS.drop,
    level: 0.75,
    notes: {
      ringtone: [
        [76, 0, 0.8],
        [81, 0.16, 0.9],
        [76, 0.9, 0.8],
        [81, 1.06, 0.9],
      ],
      ringback: [[69, 0, 0.5]],
      message: [[84, 0, 0.7]],
      mention: [
        [84, 0, 0.7],
        [88, 0.1, 0.8],
      ],
      connected: [
        [76, 0, 0.6],
        [83, 0.1, 0.7],
      ],
      ended: [
        [76, 0, 0.6],
        [69, 0.1, 0.6],
      ],
      joined: [[79, 0, 0.5]],
      left: [[72, 0, 0.5]],
      reconnecting: [[67, 0, 0.55]],
      failed: [
        [64, 0, 0.7],
        [60, 0.16, 0.7],
      ],
    },
  },
  classic: {
    instrument: INSTRUMENTS.bell,
    level: 0.7,
    notes: {
      ringtone: [...trill(0, 0.9), ...trill(1.25, 2.15)],
      ringback: [
        [69, 0, 0.5],
        [72, 0, 0.35],
      ],
      message: [[84, 0, 0.7]],
      mention: [
        [84, 0, 0.7],
        [84, 0.16, 0.7],
      ],
      connected: [
        [79, 0, 0.6],
        [84, 0.14, 0.7],
      ],
      ended: [
        [79, 0, 0.6],
        [72, 0.16, 0.6],
      ],
      joined: [[81, 0, 0.45]],
      left: [[74, 0, 0.45]],
      reconnecting: [
        [72, 0, 0.5],
        [72, 0.24, 0.4],
      ],
      failed: [
        [67, 0, 0.6],
        [67, 0.28, 0.6],
        [63, 0.56, 0.6],
      ],
    },
  },
  professional: {
    instrument: INSTRUMENTS.keys,
    level: 0.75,
    notes: {
      ringtone: [
        [60, 0, 0.5],
        [67, 0, 0.6],
        [76, 0, 0.7],
        [79, 0.3, 0.7],
        [74, 0.6, 0.65],
        [57, 1.2, 0.5],
        [67, 1.2, 0.6],
        [72, 1.2, 0.7],
        [76, 1.5, 0.7],
        [71, 1.8, 0.6],
      ],
      ringback: [
        [64, 0, 0.45],
        [67, 0, 0.45],
      ],
      message: [
        [72, 0, 0.6],
        [79, 0.07, 0.6],
      ],
      mention: [
        [72, 0, 0.6],
        [79, 0.07, 0.6],
        [84, 0.2, 0.7],
      ],
      connected: [
        [67, 0, 0.55],
        [72, 0.1, 0.65],
      ],
      ended: [
        [72, 0, 0.55],
        [67, 0.12, 0.55],
      ],
      joined: [[76, 0, 0.45]],
      left: [[69, 0, 0.45]],
      reconnecting: [
        [69, 0, 0.5],
        [67, 0.2, 0.45],
      ],
      failed: [
        [63, 0, 0.65],
        [60, 0.2, 0.65],
      ],
    },
  },
  soft: {
    instrument: INSTRUMENTS.air,
    level: 0.8,
    notes: {
      ringtone: [
        [57, 0, 0.5],
        [69, 0, 0.6],
        [73, 0.45, 0.6],
        [76, 0.9, 0.65],
        [54, 1.6, 0.5],
        [69, 1.6, 0.6],
        [78, 2, 0.55],
      ],
      ringback: [
        [57, 0, 0.5],
        [64, 0, 0.4],
      ],
      message: [
        [73, 0, 0.6],
        [76, 0.12, 0.6],
      ],
      mention: [
        [73, 0, 0.6],
        [76, 0.12, 0.6],
        [81, 0.24, 0.65],
      ],
      connected: [
        [64, 0, 0.5],
        [69, 0.14, 0.6],
      ],
      ended: [
        [69, 0, 0.55],
        [64, 0.16, 0.55],
      ],
      joined: [[73, 0, 0.45]],
      left: [[66, 0, 0.45]],
      reconnecting: [[62, 0, 0.55]],
      failed: [
        [60, 0, 0.6],
        [57, 0.24, 0.6],
      ],
    },
  },
}

/** Seconds from the beginning of a repeated sound to the next one. */
export const LOOP_SECONDS = { ringtone: 4, ringback: 4 } as const

function play(target: Float32Array, [pitch, start, gain = 1]: Note, { partials, attack }: Instrument): void {
  const frequency = 440 * 2 ** ((pitch - 69) / 12)
  const first = Math.round(start * SAMPLE_RATE)
  for (const [ratio, loudness, decay] of partials) {
    const step = (2 * Math.PI * frequency * ratio) / SAMPLE_RATE
    // What is above half of the sample rate would come back as a wrong, low tone.
    if (step > 2.6) continue
    // Higher notes fade faster, as they do on every real instrument.
    const fade = decay * (440 / Math.max(220, frequency)) ** 0.35
    const length = Math.min(target.length - first, Math.round((attack + fade * 6) * SAMPLE_RATE))
    const perSample = Math.exp(-1 / (fade * SAMPLE_RATE))
    const rise = attack * SAMPLE_RATE
    let envelope = gain * loudness
    for (let i = 0; i < length; i++) {
      const open = i < rise ? 0.5 - 0.5 * Math.cos((Math.PI * i) / rise) : 1
      target[first + i]! += Math.sin(step * i) * envelope * open
      envelope *= perSample
    }
  }
}

/** A few darker and darker echoes. They take the dryness away without sounding like a hall. */
function addRoom(samples: Float32Array, amount: number): void {
  for (const seconds of [0.0297, 0.0371, 0.0457]) {
    const delay = Math.round(seconds * SAMPLE_RATE)
    const line = new Float32Array(samples.length)
    let dark = 0
    for (let i = delay; i < samples.length; i++) {
      dark += 0.35 * (samples[i - delay]! + line[i - delay]! * 0.62 - dark)
      line[i] = dark
    }
    for (let i = 0; i < samples.length; i++) samples[i]! += line[i]! * amount * 0.5
  }
}

/** The finished sound as samples between -1 and 1. The same input always gives the same result. */
export function render(profile: Audible, name: SoundName): Float32Array<ArrayBuffer> {
  const { instrument, level, notes } = SETS[profile]
  const end = Math.max(...notes[name].map(([, start]) => start))
  const longest = Math.max(...instrument.partials.map(([, , decay]) => decay))
  const limit = name === 'ringtone' || name === 'ringback' ? LOOP_SECONDS[name] - 0.05 : 2
  const samples = new Float32Array(Math.round(Math.min(limit, end + longest * 4 + 0.15) * SAMPLE_RATE))
  for (const note of notes[name]) play(samples, note, instrument)
  addRoom(samples, instrument.room)
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  // The loudest note of a sound says how loud the whole sound is meant to be.
  const wanted = Math.max(...notes[name].map(([, , gain = 1]) => gain))
  const scale = (level * (0.55 + 0.45 * wanted)) / peak
  const closing = 0.05 * SAMPLE_RATE
  for (let i = 0; i < samples.length; i++)
    samples[i]! *= scale * Math.min(1, (samples.length - 1 - i) / closing)
  return samples
}
