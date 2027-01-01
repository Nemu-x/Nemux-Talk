import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { parseConfig, Session } from '@nemux/auth'
import { OcsClient, TalkApi } from '@nemux/talk-api'

/** The temporary server that scripts/ci/nextcloud.sh starts. Never point this at a real one. */
export const ORIGIN = 'http://localhost'
/** Set when Nextcloud lives in a folder. Then it also runs without pretty URLs. */
export const ROOT = process.env.NEMUX_ROOT ?? ''
/** Where the server puts Nemux Talk, or the path of the container. Nothing of it may work outside of this path. */
export const APP =
  process.env.NEMUX_APP || (ROOT ? `${ROOT}/index.php/apps/nemux_talk/` : '/apps/nemux_talk/')
export const PASSWORD = 'nemux-test-password-1'

const docker = (...args: string[]) =>
  execFileSync('docker', ['exec', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()

export const occ = (...args: string[]) =>
  docker('-u', 'www-data', 'nemux-nextcloud', 'php', 'occ', '--no-interaction', ...args)
export const shell = (command: string) => docker('nemux-nextcloud', 'sh', '-c', command)
/** Main version of the server in this run, see scripts/ci/nextcloud.sh. */
export const NEXTCLOUD = process.env.NEMUX_NEXTCLOUD || '34'
/** The Notifications app has a Web Push of its own since Nextcloud 34. Before, it only keeps a list. */
export const STOCK_PUSH = NEXTCLOUD !== '33'
/** The same database as in scripts/ci/nextcloud.sh. */
export const MYSQL = process.env.NEMUX_DB === 'mysql'
export const sql = (query: string) =>
  MYSQL
    ? docker(
        ...['-e', `MYSQL_PWD=${PASSWORD}`, 'nemux-database', 'mysql', '-h', '127.0.0.1', '-u', 'nextcloud'],
        ...['-NBe', query, 'nextcloud'],
      )
    : docker('nemux-database', 'psql', '-h', 'localhost', '-U', 'nextcloud', '-Atc', query)

/** A test that failed in a call leaves it behind, and then the next call would not ring. */
export const endCalls = () => {
  sql('DELETE FROM oc_talk_sessions')
  sql('UPDATE oc_talk_rooms SET active_since = NULL, call_flag = 0')
}

/**
 * Runs the job for failed pushes now instead of after the waiting time. It must not block:
 * the job talks to the push receiver, which runs in this process.
 */
export async function runPushJob(): Promise<void> {
  sql('UPDATE oc_nemux_push_queue SET next_at = 0')
  const id = sql(String.raw`SELECT id FROM oc_jobs WHERE class LIKE '%NemuxTalk%DeliverJob'`)
  const command = ['php', 'occ', '--no-interaction', 'background-job:execute', '--force-execute', id]
  await promisify(execFile)('docker', ['exec', '-u', 'www-data', 'nemux-nextcloud', ...command])
}

/** A signed-in browser without the browser: cookies, CSRF token, and the real API client. */
export class Client {
  private cookies = new Map<string, string>()
  readonly session: Session
  readonly http: OcsClient
  readonly api: TalkApi

  constructor() {
    const fetcher = ((url: string, init?: RequestInit) => this.fetch(url, init)) as typeof fetch
    this.session = new Session(parseConfig({ nextcloudRoot: ROOT }, APP), fetcher)
    this.http = new OcsClient(this.session, fetcher)
    this.api = new TalkApi(this.http)
  }

  static async login(user: string, password = PASSWORD): Promise<Client> {
    const client = new Client()
    await client.fetch('/index.php/login')
    const requesttoken = await client.session.refreshToken()
    const response = await client.fetch('/index.php/login', {
      method: 'POST',
      redirect: 'manual',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ user, password, requesttoken, timezone: 'UTC', timezone_offset: '0' }),
    })
    if (response.status !== 303 || /\/login/.test(response.headers.get('location') ?? '')) {
      throw new Error(`Login of ${user} failed: ${response.status} ${response.headers.get('location')}`)
    }
    await client.session.refreshToken()
    return client
  }

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('Cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    // Apache closes idle connections while a test waits for something else.
    headers.set('Connection', 'close')
    const path = url.startsWith(ROOT) ? url : ROOT + url
    const response = await fetch(new URL(path, ORIGIN), { ...init, headers, credentials: undefined })
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';')
      const index = pair.indexOf('=')
      const [name, value] = [pair.slice(0, index), pair.slice(index + 1)]
      if (value === 'deleted' || /max-age=0/i.test(line)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    return response
  }

  async logout(): Promise<void> {
    await this.fetch(this.session.logoutUrl(), { redirect: 'manual' })
    // Nextcloud ends the cleaning up with the page that a browser is sent to.
    await this.fetch('/index.php/login?clear=1')
  }

  async send(token: string, text: string, replyTo?: number) {
    const referenceId = crypto.randomUUID().replace(/-/g, '').repeat(2)
    return (await this.api.send(token, text, { referenceId, replyTo }))!
  }
}
