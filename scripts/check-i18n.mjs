// Every key that the interface uses exists, and every language has the same keys.
import { readdirSync, readFileSync } from 'node:fs'

const folder = new URL('../apps/web/src/', import.meta.url)
const catalogs = Object.fromEntries(
  readdirSync(new URL('i18n/', folder))
    .filter((name) => name.endsWith('.json'))
    .map((name) => [name, JSON.parse(readFileSync(new URL(`i18n/${name}`, folder), 'utf8'))]),
)
const PLURAL = /_(zero|one|two|few|many|other)$/
const keys = (catalog) => new Set(Object.keys(catalog).map((key) => key.replace(PLURAL, '')))
const english = keys(catalogs['en.json'])
const problems = []

for (const [name, catalog] of Object.entries(catalogs)) {
  const own = keys(catalog)
  for (const key of english) if (!own.has(key)) problems.push(`${name}: "${key}" is missing`)
  for (const key of own) if (!english.has(key)) problems.push(`${name}: "${key}" is not in en.json`)
}

const used = new Set()
const prefixes = new Set()
for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(vue|ts)$/.test(entry.name)) continue
  const source = readFileSync(`${entry.parentPath}/${entry.name}`, 'utf8')
  for (const [, key] of source.matchAll(/['"]([a-z]+(?:\.[\w-]+)+)['"]/gi))
    if (english.has(key)) used.add(key)
  for (const [, key] of source.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g)) {
    used.add(key)
    if (!english.has(key)) problems.push(`${entry.name}: "${key}" does not exist`)
  }
  for (const [, prefix] of source.matchAll(/\bt\(\s*`([^`$]+)\$\{/g)) {
    prefixes.add(prefix)
    if (![...english].some((key) => key.startsWith(prefix)))
      problems.push(`${entry.name}: nothing starts with "${prefix}"`)
  }
}
for (const key of english) {
  if (!used.has(key) && ![...prefixes].some((prefix) => key.startsWith(prefix)))
    problems.push(`en.json: "${key}" is not used`)
}

// The page of the administrator is translated by Nextcloud, with the English text as the key.
const app = new URL('../apps/nextcloud-app/', import.meta.url)
const template = readFileSync(new URL('templates/admin.php', app), 'utf8')
const russian = JSON.parse(readFileSync(new URL('l10n/ru.json', app), 'utf8')).translations
const texts = new Set([...template.matchAll(/->t\('([^']+)'/g)].map(([, text]) => text))
for (const text of texts) if (!russian[text]) problems.push(`l10n/ru.json: "${text}" is missing`)
for (const text of Object.keys(russian))
  if (!texts.has(text)) problems.push(`l10n/ru.json: "${text}" is not used`)

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`${english.size} keys in ${Object.keys(catalogs).length} languages`)
