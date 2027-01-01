import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  type ECDH,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:https'

const DIR = process.env.NEMUX_TEST_DIR ?? 'build/test'
const PORT = 8443
const base64url = (data: Buffer) => data.toString('base64url')

export interface ReceivedPush {
  payload: Record<string, unknown>
  headers: Record<string, string | string[] | undefined>
  /** Public key that the sender signed with. */
  senderKey: string
  at: number
}

/** One browser subscription, with the private key that normally stays inside the browser. */
export class Device {
  readonly id = randomBytes(12).toString('hex')
  readonly endpoint = `https://localhost:${PORT}/push/${this.id}`
  readonly received: ReceivedPush[] = []
  /** Answers for the next requests; afterwards every push is accepted. */
  answers: { status: number; headers?: Record<string, string>; delayMs?: number }[] = []
  requests = 0
  /** The browser has unsubscribed. */
  gone = false
  onPush: ((push: ReceivedPush) => void) | null = null
  private readonly ecdh: ECDH = createECDH('prime256v1')
  private readonly secret = randomBytes(16)
  private next = 0

  constructor() {
    this.ecdh.generateKeys()
  }

  get keys() {
    return { p256dh: base64url(this.ecdh.getPublicKey()), auth: base64url(this.secret) }
  }

  /** RFC 8188 and RFC 8291, the way a browser does it. */
  decrypt(body: Buffer): Record<string, unknown> {
    const [salt, sender, cipher] = [body.subarray(0, 16), body.subarray(21, 86), body.subarray(86)]
    const derive = (key: Buffer, salt: Buffer, info: Buffer | string, length: number) =>
      Buffer.from(hkdfSync('sha256', key, salt, info, length))
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), this.ecdh.getPublicKey(), sender])
    const input = derive(this.ecdh.computeSecret(sender), this.secret, info, 32)
    const key = derive(input, salt, 'Content-Encoding: aes128gcm\0', 16)
    const decipher = createDecipheriv(
      'aes-128-gcm',
      key,
      derive(input, salt, 'Content-Encoding: nonce\0', 12),
    )
    decipher.setAuthTag(cipher.subarray(-16))
    const plain = Buffer.concat([decipher.update(cipher.subarray(0, -16)), decipher.final()])
    // The text ends with a 2, and any number of zeros may follow to hide its length.
    const end = plain.findLastIndex((byte) => byte !== 0)
    if (plain[end] !== 2) throw new Error('Wrong padding')
    return JSON.parse(plain.subarray(0, end).toString('utf8'))
  }

  /** The next push that was not looked at yet. */
  async take(timeoutMs = 10_000): Promise<ReceivedPush> {
    const end = Date.now() + timeoutMs
    while (this.received.length <= this.next) {
      if (Date.now() > end) throw new Error('No push arrived')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return this.received[this.next++]!
  }

  /** Waits a moment and returns how many unseen pushes there are, for "nothing arrives". */
  async unseen(waitMs = 1500): Promise<number> {
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    return this.received.length - this.next
  }
}

/** Stands in for the push service of a browser. Says nothing about delivery to real devices. */
export class PushReceiver {
  private devices = new Map<string, Device>()
  private server: Server
  readonly problems: string[] = []
  /** Nobody answers, as if the network of the push service was gone. */
  down = false

  constructor() {
    this.server = createServer(
      { key: readFileSync(`${DIR}/push.key`), cert: readFileSync(`${DIR}/push.crt`) },
      (request, response) => {
        const chunks: Buffer[] = []
        request.on('data', (chunk: Buffer) => chunks.push(chunk))
        request.on('end', () => {
          const device = this.devices.get(request.url?.split('/').pop() ?? '')
          if (!device) return void response.writeHead(404).end()
          if (this.down) return void request.socket.destroy()
          device.requests++
          const answer = device.answers.shift() ?? { status: device.gone ? 410 : 201 }
          if (answer.status < 300) {
            try {
              const { key: senderKey, audience } = checkSender(String(request.headers.authorization))
              // Nextcloud's own pushes come without "v", ours with it.
              const payload = device.decrypt(Buffer.concat(chunks))
              if ('v' in payload && audience !== `https://localhost:${PORT}`)
                throw new Error('Wrong audience')
              const push = { payload, headers: request.headers, senderKey, at: Date.now() }
              device.received.push(push)
              device.onPush?.(push)
            } catch (error) {
              this.problems.push(String(error))
            }
          }
          setTimeout(() => response.writeHead(answer.status, answer.headers).end(), answer.delayMs ?? 0)
        })
      },
    )
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve, reject) => this.server.once('error', reject).listen(PORT, resolve))
    return this
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise((resolve) => this.server.close(resolve))
  }

  device(): Device {
    const device = new Device()
    this.devices.set(device.id, device)
    return device
  }
}

/** RFC 8292: the token is signed, for this service, and not valid for long. */
function checkSender(authorization: string): { key: string; audience: string } {
  const [, token = '', key = ''] = /^vapid t=([^,\s]+),\s*k=(\S+)$/.exec(authorization) ?? []
  const [header, claims, signature] = token.split('.') as [string, string, string]
  const point = Buffer.from(key, 'base64url')
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64url(point.subarray(1, 33)),
    y: base64url(point.subarray(33)),
  }
  const publicKey = createPublicKey({ key: jwk, format: 'jwk' })
  const signed = Buffer.from(`${header}.${claims}`)
  const valid = verify(
    'sha256',
    signed,
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature, 'base64url'),
  )
  const { aud, exp, sub } = JSON.parse(Buffer.from(claims, 'base64url').toString()) as Record<
    string,
    string | number
  >
  if (!valid) throw new Error('Wrong VAPID signature')
  // The library that Nextcloud uses leaves out the port.
  if (!/^https:\/\/localhost(:\d+)?$/.test(String(aud))) throw new Error(`Wrong audience ${aud}`)
  const seconds = Number(exp) - Date.now() / 1000
  if (seconds < 0 || seconds > 86_400) throw new Error(`Wrong expiry in ${seconds} seconds`)
  if (!/^(https:|mailto:)/.test(String(sub))) throw new Error(`Wrong contact ${sub}`)
  return { key, audience: String(aud) }
}
