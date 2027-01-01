import { Backoff, parseRetryAfter, sleep } from '@nemux/shared'
import { describe, expect, it } from 'vitest'

describe('Backoff', () => {
  it('doubles up to the limit and starts over after a reset', () => {
    const backoff = new Backoff({ initialMs: 1000, maxMs: 5000, random: () => 0.5 })
    expect([backoff.next(), backoff.next(), backoff.next(), backoff.next()]).toEqual([1000, 2000, 4000, 5000])
    backoff.reset()
    expect(backoff.next()).toBe(1000)
  })

  it('spreads clients that lost the same server', () => {
    const first = (random: number) =>
      new Backoff({ initialMs: 1000, maxMs: 5000, random: () => random }).next()
    expect(first(0)).toBe(500)
    expect(first(0.999)).toBeGreaterThan(1400)
  })
})

describe('parseRetryAfter', () => {
  it('reads seconds and dates', () => {
    const now = Date.parse('2026-01-01T00:00:00Z')
    expect(parseRetryAfter('7')).toBe(7000)
    expect(parseRetryAfter('Thu, 01 Jan 2026 00:01:00 GMT', now)).toBe(60_000)
    expect(parseRetryAfter('Wed, 31 Dec 2025 00:00:00 GMT', now)).toBe(0)
    expect(parseRetryAfter('soon')).toBeNull()
    expect(parseRetryAfter(null)).toBeNull()
  })
})

it('sleep ends early when it is aborted', async () => {
  const controller = new AbortController()
  const pending = sleep(60_000, controller.signal)
  controller.abort(new Error('stop'))
  await expect(pending).rejects.toThrow('stop')
})
