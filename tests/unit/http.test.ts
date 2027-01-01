import { parseConfig, Session } from '@nemux/auth'
import { ApiError, encodeQuery, NetworkError, OcsClient, path } from '@nemux/talk-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const config = parseConfig({ nextcloudRoot: '/cloud' }, '/talk/')
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), init)
const ocs = (data: unknown, init: ResponseInit = {}) => json({ ocs: { meta: {}, data } }, init)

describe('OcsClient', () => {
  let answers: (() => Response | Promise<Response>)[]
  const calls: { url: string; init: RequestInit }[] = []
  const fetcher = vi.fn(async (url: RequestInfo | URL, init: RequestInit = {}) => {
    if (String(url).endsWith('/csrftoken')) return json({ token: 'csrf' })
    calls.push({ url: String(url), init })
    return answers.shift()!()
  }) as unknown as typeof fetch
  let client: OcsClient

  beforeEach(() => {
    calls.length = 0
    client = new OcsClient(new Session(config, fetcher), fetcher)
  })

  it('sends the CSRF token and unwraps the answer', async () => {
    answers = [() => ocs({ ok: 1 })]
    expect((await client.ocs('POST', '/x', { body: { a: 1 } })).data).toEqual({ ok: 1 })
    expect(calls[0]!.url).toBe('/cloud/ocs/v2.php/x')
    expect(calls[0]!.init.headers).toMatchObject({ requesttoken: 'csrf', 'OCS-APIRequest': 'true' })
    expect(calls[0]!.init.body).toBe('{"a":1}')
  })

  it('never repeats a POST whose fate is unknown', async () => {
    answers = [() => Promise.reject(new TypeError('offline'))]
    await expect(client.ocs('POST', '/x')).rejects.toBeInstanceOf(NetworkError)
    answers = [() => ocs([], { status: 503 })]
    await expect(client.ocs('POST', '/x')).rejects.toBeInstanceOf(ApiError)
    expect(calls).toHaveLength(2)
  })

  it('waits as long as the server asks before it repeats a GET', async () => {
    vi.useFakeTimers()
    answers = [() => ocs([], { status: 429, headers: { 'Retry-After': '5' } }), () => ocs('fine')]
    const result = client.ocs('GET', '/x')
    await vi.advanceTimersByTimeAsync(4900)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(200)
    expect((await result).data).toBe('fine')
    vi.useRealTimers()
  })

  it('repeats a request after a failed CSRF check, but not because of the lobby', async () => {
    answers = [() => new Response('CSRF check failed', { status: 412 }), () => ocs('fine')]
    expect((await client.ocs('POST', '/x')).data).toBe('fine')
    answers = [() => ocs({ lobby: 1 }, { status: 412 })]
    await expect(client.ocs('POST', '/x')).rejects.toMatchObject({ status: 412 })
    expect(calls).toHaveLength(3)
  })

  it('reports an expired session', async () => {
    const expired = vi.fn()
    client.on('unauthorized', expired)
    answers = [() => ocs([], { status: 401 })]
    await expect(client.ocs('GET', '/x')).rejects.toMatchObject({ status: 401 })
    expect(expired).toHaveBeenCalledOnce()
  })
})

it('builds addresses without injection', () => {
  expect(path`/room/${'../a?b'}/x`).toBe('/room/..%2Fa%3Fb/x')
  expect(encodeQuery({ a: true, b: undefined, c: [1, 2], d: 'x&y' })).toBe('?a=1&c%5B%5D=1&c%5B%5D=2&d=x%26y')
})

describe('parseConfig', () => {
  it('drops everything that is not a valid value', () => {
    const result = parseConfig(
      {
        appBase: '//evil.example/',
        nextcloudRoot: 'https://evil.example',
        branding: {
          primaryColor: 'red;background:url(x)',
          supportUrl: 'javascript:alert(1)',
          name: '  ',
          script: 'x',
        },
      },
      '/talk/',
    )
    expect(result).toMatchObject({ appBase: '/talk/', nextcloudRoot: '', mode: 'static' })
    expect(result.branding).toMatchObject({ primaryColor: '#2f6bff', supportUrl: '', name: 'Nemux Talk' })
    expect(result.branding).not.toHaveProperty('script')
  })

  it('makes addresses for servers in a sub path', () => {
    const session = new Session(parseConfig({ nextcloudRoot: '/cloud/', frontController: false }, '/talk/'))
    expect(session.loginUrl('/talk/app/chats')).toBe(
      '/cloud/index.php/login?redirect_url=%2Ftalk%2Fapp%2Fchats',
    )
  })
})
