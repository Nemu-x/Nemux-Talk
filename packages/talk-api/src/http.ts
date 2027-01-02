import type { Session } from '@nemux/auth'
import { Backoff, Emitter, parseRetryAfter, sleep } from '@nemux/shared'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data: unknown = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The request may or may not have reached the server; callers must not blindly repeat it. */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('Network request failed', { cause })
    this.name = 'NetworkError'
  }
}

export interface OcsResult<T> {
  status: number
  data: T
  headers: Headers
}

export type Query = Record<string, string | number | boolean | undefined | (string | number)[]>

export interface RequestOptions {
  query?: Query
  /** A form or a text is sent as it is, everything else as JSON. */
  body?: unknown
  headers?: Record<string, string>
  signal?: AbortSignal
  /** Retries on 429/503 for idempotent requests. Defaults to 3 for GET and 0 otherwise. */
  retries?: number
  timeoutMs?: number
  /** The request is finished even when the page is closed. */
  keepalive?: boolean
}

export function encodeQuery(query: Query | undefined): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined) continue
    if (Array.isArray(value)) value.forEach((item) => params.append(`${key}[]`, String(item)))
    else params.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** Joins a path template with encoded parameters: path`/room/${token}`. */
export function path(strings: TemplateStringsArray, ...values: (string | number)[]): string {
  return strings.reduce((out, part, i) => out + encodeURIComponent(String(values[i - 1])) + part)
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

export class OcsClient extends Emitter<{ unauthorized: void }> {
  constructor(
    readonly session: Session,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {
    super()
  }

  get root(): string {
    return this.session.config.nextcloudRoot
  }

  async raw(method: string, url: string, options: RequestOptions = {}): Promise<Response> {
    const { body } = options
    const plain = typeof body === 'string' || body instanceof FormData
    let retries = options.retries ?? (method === 'GET' ? 3 : 0)
    let csrfRetried = false
    const backoff = new Backoff({ initialMs: 1000, maxMs: 30_000 })
    for (;;) {
      if (!this.session.requestToken) await this.session.refreshToken()
      const timeout = AbortSignal.timeout(options.timeoutMs ?? 30_000)
      let response: Response
      try {
        response = await this.fetcher(url + encodeQuery(options.query), {
          method,
          credentials: 'same-origin',
          cache: 'no-store',
          keepalive: options.keepalive ?? false,
          signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
          headers: {
            Accept: 'application/json',
            'OCS-APIRequest': 'true',
            requesttoken: this.session.requestToken,
            ...(body === undefined || plain ? {} : { 'Content-Type': 'application/json' }),
            ...options.headers,
          },
          body: body === undefined ? undefined : plain ? body : JSON.stringify(body),
        })
      } catch (error) {
        if (options.signal?.aborted || isAbort(error)) throw error
        throw new NetworkError(error)
      }
      if (response.status === 401) {
        this.emit('unauthorized', undefined)
        return response
      }
      // Talk also uses 412 for the lobby, so the body decides. A request that failed the
      // CSRF check was never executed, which makes repeating it safe for every method.
      if (response.status === 412 && !csrfRetried && (await isCsrfFailure(response))) {
        csrfRetried = true
        await this.session.refreshToken()
        continue
      }
      if ((response.status === 429 || response.status === 503) && retries > 0) {
        retries--
        const wait = parseRetryAfter(response.headers.get('Retry-After')) ?? backoff.next()
        await sleep(Math.min(wait, 120_000), options.signal)
        continue
      }
      return response
    }
  }

  async ocs<T>(method: string, route: string, options: RequestOptions = {}): Promise<OcsResult<T>> {
    const response = await this.raw(method, `${this.root}/ocs/v2.php${route}`, options)
    if (response.status === 304) return { status: 304, data: [] as T, headers: response.headers }
    const body = (await response.json().catch(() => null)) as {
      ocs?: { data?: unknown; meta?: { message?: string } }
    } | null
    const data = body?.ocs?.data
    if (!response.ok) {
      const code = (data as { error?: string; message?: string } | null | undefined) ?? {}
      throw new ApiError(
        response.status,
        code.error || code.message || body?.ocs?.meta?.message || `HTTP ${response.status}`,
        data,
      )
    }
    if (data === undefined) throw new ApiError(response.status, 'Malformed OCS response')
    return { status: response.status, data: data as T, headers: response.headers }
  }
}

async function isCsrfFailure(response: Response): Promise<boolean> {
  const text = await response
    .clone()
    .text()
    .catch(() => '')
  return /CSRF check failed/i.test(text)
}
