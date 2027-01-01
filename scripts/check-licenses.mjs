// Everything in the lock file needs a licence that fits AGPL-3.0-or-later.
import { readFileSync } from 'node:fs'

const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'PSF-2.0',
  'Python-2.0',
  'Unlicense',
])
const fits = (licence) =>
  /^\(?[^()]+ OR [^()]+\)?$/.test(licence)
    ? licence.replace(/[()]/g, '').split(' OR ').some(fits)
    : licence
        .replace(/[()]/g, '')
        .split(' AND ')
        .every((name) => ALLOWED.has(name))

const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const wrong = Object.entries(packages).filter(
  ([path, { link, license }]) => path !== '' && !link && !fits(String(license ?? 'unknown')),
)
for (const [path, { license }] of wrong) console.error(`${path}: ${license ?? 'unknown licence'}`)
if (wrong.length > 0) process.exit(1)
console.log(`${Object.keys(packages).length - 1} packages checked`)
