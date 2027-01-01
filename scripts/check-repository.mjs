// Cheap checks on the tracked text: nothing private in the repository, and nothing in the
// code that could reach beyond Nemux Talk. gitleaks looks for secrets in the history.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const SELF = 'scripts/check-repository.mjs'
const code = (file) => /^(apps|packages)\//.test(file) && /\.(ts|vue|js|php)$/.test(file)
const text = (file) => !/\.(png|lock)$|^package-lock\.json$/.test(file)

const rules = [
  { where: text, pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/, why: 'private key' },
  {
    where: text,
    pattern:
      /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/,
    why: 'address of a private network; use example.com or 192.0.2.0/24',
  },
  {
    where: text,
    pattern:
      /\b[\w.+-]+@(?!example\.(?:com|org)|users\.noreply\.github\.com|[\w.-]*\.example\b)[a-z0-9-]+\.[a-z]{2,}(?![\w./-]*[:@])\b/i,
    why: 'e-mail address; use example.com',
  },
  {
    where: (file) => file.startsWith('apps/nextcloud-app/') && file.endsWith('.php'),
    pattern: /\bOC(?:\\|::|_[A-Z])/,
    why: 'private API of Nextcloud, the App Store allows only OCP',
  },
  { where: code, pattern: /getRegistrations\s*\(/, why: 'lists the service workers of other apps' },
  { where: code, pattern: /scope:\s*(['"`])\/\1/, why: 'service worker for the whole server' },
  { where: code, pattern: /MutationObserver/, why: 'observes a document it may not own' },
  {
    where: code,
    pattern: /\.(?:inner|outer)HTML\s*=|insertAdjacentHTML|document\.write|v-html/,
    why: 'unsafe markup',
  },
  { where: code, pattern: /\beval\s*\(|new Function\s*\(/, why: 'code from text' },
  {
    where: (file) => file.startsWith('apps/nextcloud-app/') && file.endsWith('.php'),
    pattern:
      /REQUEST_URI|ob_start\(\s*[^)\s]|'(?:\/sw\.js|\/service-worker\.js|\/manifest\.json|[^']*manifest\.webmanifest)'/,
    why: 'takes over requests or routes of other apps',
  },
]

let failed = false
for (const file of files) {
  if (file === SELF) continue
  const active = rules.filter((rule) => rule.where(file))
  if (active.length === 0) continue
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, index) => {
      for (const { pattern, why } of active) {
        if (!pattern.test(line)) continue
        failed = true
        console.error(`${file}:${index + 1}: ${why}`)
      }
    })
}
if (failed) process.exit(1)
console.log(`${files.length} files checked`)
