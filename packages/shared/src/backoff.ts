export interface BackoffOptions {
  initialMs: number
  maxMs: number
  random?: () => number
}

/**
 * Exponential backoff with jitter in [0.5, 1.5) of the nominal delay, so that clients
 * that lost the same server do not all come back at the same moment.
 */
export class Backoff {
  private attempt = 0

  constructor(private readonly options: BackoffOptions) {}

  next(): number {
    const nominal = Math.min(this.options.initialMs * 2 ** this.attempt, this.options.maxMs)
    this.attempt++
    return Math.round(nominal * (0.5 + (this.options.random ?? Math.random)()))
  }

  reset(): void {
    this.attempt = 0
  }

  get attempts(): number {
    return this.attempt
  }
}

/** Parses a Retry-After header (seconds or HTTP date) to milliseconds. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
