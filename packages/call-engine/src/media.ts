export type MediaProblem = 'denied' | 'not-found' | 'in-use' | 'unsupported' | 'failed'

export class MediaError extends Error {
  constructor(
    readonly problem: MediaProblem,
    readonly kind: 'audio' | 'video' | 'screen',
  ) {
    super(`${kind}: ${problem}`)
    this.name = 'MediaError'
  }
}

export function classifyMediaError(error: unknown): MediaProblem {
  switch ((error as { name?: string } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'not-found'
    case 'NotReadableError':
    case 'AbortError':
      return 'in-use'
    case 'TypeError':
      return 'unsupported'
    default:
      return 'failed'
  }
}

export interface DevicePreferences {
  audioDeviceId?: string
  videoDeviceId?: string
  facingMode?: 'user' | 'environment'
  videoQuality?: 'low' | 'medium' | 'high'
}

const HEIGHT = { low: 360, medium: 720, high: 1080 } as const

export async function captureTrack(
  kind: 'audio' | 'video',
  preferences: DevicePreferences,
): Promise<MediaStreamTrack> {
  const devices = navigator.mediaDevices as MediaDevices | undefined
  if (!devices?.getUserMedia) throw new MediaError('unsupported', kind)
  const constraints: MediaStreamConstraints =
    kind === 'audio'
      ? {
          audio: {
            deviceId: preferences.audioDeviceId ? { ideal: preferences.audioDeviceId } : undefined,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }
      : {
          video: {
            height: { ideal: HEIGHT[preferences.videoQuality ?? 'medium'] },
            frameRate: { max: 30 },
            ...(preferences.facingMode
              ? { facingMode: { ideal: preferences.facingMode } }
              : preferences.videoDeviceId
                ? { deviceId: { ideal: preferences.videoDeviceId } }
                : {}),
          },
        }
  try {
    const track = (await devices.getUserMedia(constraints)).getTracks()[0]
    if (!track) throw new MediaError('not-found', kind)
    return track
  } catch (error) {
    throw error instanceof MediaError ? error : new MediaError(classifyMediaError(error), kind)
  }
}

export const screenShareSupported = (): boolean =>
  typeof navigator !== 'undefined' &&
  typeof (navigator.mediaDevices as MediaDevices | undefined)?.getDisplayMedia === 'function'

/** Reports speaking state from the input level, with hysteresis so the indicator does not flicker. */
export class SpeechDetector {
  private context: AudioContext | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  start(track: MediaStreamTrack, onChange: (speaking: boolean) => void): void {
    this.stop()
    if (typeof AudioContext === 'undefined') return
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(new MediaStream([track])).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    let speaking = false
    let quietSince = 0
    this.context = context
    this.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
      const loud = track.enabled && level > 0.02
      if (loud) quietSince = 0
      else quietSince ||= Date.now()
      const next = loud || (speaking && Date.now() - quietSince < 800)
      if (next !== speaking) {
        speaking = next
        onChange(speaking)
      }
    }, 150)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    void this.context?.close()
    this.context = null
  }
}
