// Draws the app icons. Run it by hand after changing the logo: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

const out = new URL('../apps/web/public/icons/', import.meta.url)
const SAMPLES = 4

const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t)
const segment = (x, y, [x1, y1], [x2, y2]) => {
  const t = Math.max(
    0,
    Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)),
  )
  return Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1))
}
const box = (x, y, half, radius) => {
  const [dx, dy] = [Math.abs(x) - half + radius, Math.abs(y) - half + radius]
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius
}

/** Colour of one point; coordinates run from -0.5 to 0.5. */
function shade(x, y, { scale, corner }) {
  if (corner && box(x, y, 0.5, 0.22) > 0) return [0, 0, 0, 0]
  const background = mix([61, 125, 255], [24, 62, 205], x / 2 + y / 2 + 0.5)
  const [u, v] = [x / scale, y / scale]
  const tail = u > -0.29 && u < -0.05 && v > 0.15 && v < 0.15 + (0.24 * (-0.05 - u)) / 0.24
  const bubble = Math.hypot(u / 1.12, (v + 0.02) / 0.96) < 0.31 || tail
  if (!bubble) return [...background, 255]
  const letter = Math.min(
    segment(u, v, [-0.105, 0.11], [-0.105, -0.15]),
    segment(u, v, [-0.105, -0.15], [0.105, 0.11]),
    segment(u, v, [0.105, 0.11], [0.105, -0.15]),
  )
  return letter < 0.035 ? [...background, 255] : [255, 255, 255, 255]
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const result = Buffer.alloc(body.length + 8)
  result.writeUInt32BE(data.length, 0)
  body.copy(result, 4)
  result.writeUInt32BE(crc32(body), body.length + 4)
  return result
}

function png(size, options) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const sum = [0, 0, 0, 0]
      for (let i = 0; i < SAMPLES ** 2; i++) {
        const x = (column + ((i % SAMPLES) + 0.5) / SAMPLES) / size - 0.5
        const y = (row + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) / size - 0.5
        const [r, g, b, a] = shade(x, y, options)
        ;[r * a, g * a, b * a, a].forEach((value, k) => (sum[k] += value))
      }
      const offset = row * (size * 4 + 1) + 1 + column * 4
      for (let k = 0; k < 3; k++) raw[offset + k] = sum[3] ? Math.round(sum[k] / sum[3]) : 0
      raw[offset + 3] = Math.round(sum[3] / SAMPLES ** 2)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 6, 0, 0, 0], 8)
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(out, { recursive: true })
writeFileSync(new URL('icon-192.png', out), png(192, { scale: 1.15, corner: true }))
writeFileSync(new URL('icon-512.png', out), png(512, { scale: 1.15, corner: true }))
writeFileSync(new URL('maskable-512.png', out), png(512, { scale: 0.9, corner: false }))
writeFileSync(new URL('apple-touch-icon.png', out), png(180, { scale: 1.1, corner: false }))
