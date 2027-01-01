// Keeps the first load small. Run after "npm run build".
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const KB = 1024
const LIMITS = {
  'first load (js)': 130 * KB,
  'first load (css)': 12 * KB,
  'service worker': 12 * KB,
  everything: 420 * KB,
}

const dist = new URL('../dist/web/', import.meta.url)
const size = (file) => gzipSync(readFileSync(new URL(file, dist))).length
const sum = (files) => [...new Set(files)].reduce((total, file) => total + size(file), 0)
const manifest = JSON.parse(readFileSync(new URL('vite-manifest.json', dist), 'utf8'))

const entry = Object.values(manifest).find((chunk) => chunk.isEntry)
const reachable = new Set()
const visit = (chunk) => {
  if (reachable.has(chunk)) return
  reachable.add(chunk)
  for (const name of chunk.imports ?? []) visit(manifest[name])
}
visit(entry)

const sizes = {
  'first load (js)': sum([...reachable].map((chunk) => chunk.file)),
  'first load (css)': sum([...reachable].flatMap((chunk) => chunk.css ?? [])),
  'service worker': size('worker.js'),
  everything: sum(Object.values(manifest).flatMap((chunk) => [chunk.file, ...(chunk.css ?? [])])),
}
let failed = false
for (const [name, bytes] of Object.entries(sizes)) {
  const over = bytes > LIMITS[name]
  failed ||= over
  console.log(
    `${over ? 'TOO BIG' : 'ok     '} ${name}: ${(bytes / KB).toFixed(1)} of ${LIMITS[name] / KB} KB gzipped`,
  )
}
process.exit(failed ? 1 : 0)
