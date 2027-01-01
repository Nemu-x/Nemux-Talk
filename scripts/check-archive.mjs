// Opens the finished archive and looks at what people will really install: nothing missing,
// nothing that does not belong there, and nothing secret. gitleaks reads it as well in CI.
//   node scripts/check-archive.mjs [build/nemux_talk.tar.gz]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

const archive = process.argv[2] ?? 'build/nemux_talk.tar.gz'
const problems = []
const check = (good, text) => good || problems.push(text)
const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

/** Everything else is a mistake, also when it is harmless. */
const ALLOWED = [
  /^(CHANGELOG\.md|LICENSE|themes\.json|THIRD_PARTY_NOTICES\.md)$/,
  /^appinfo\/(info\.xml|signature\.json)$/,
  /^(css\/admin\.css|js\/(admin|boot)\.js|l10n\/[a-z]{2}\.json|img\/[a-z-]+\.svg)$/,
  /^lib\/([A-Z]\w+\/)*[A-Z]\w+\.php$/,
  /^templates\/[a-z]+\.php$/,
  /^web\/(LICENSES\.txt|vite-manifest\.json|worker\.js|assets\/[\w-]+-[\w-]{8}\.(js|css)|icons\/[a-z0-9-]+\.png)$/,
]
const REQUIRED = [
  'themes.json',
  'appinfo/info.xml',
  'LICENSE',
  'web/worker.js',
  'web/vite-manifest.json',
  'web/LICENSES.txt',
]
const FORBIDDEN = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/nemux-test-|Alice Example|localhost:8443/, 'data of the tests'],
  [
    /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/,
    'an address of a private network',
  ],
  [/sourceMappingURL=/, 'a source map'],
  [/\b(?:ghp|gho|ghs|github_pat|glpat|xox[bp])[_-][\w-]{16,}/, 'an access token'],
]

// Links, devices and paths that lead outside never reach the disk.
const lines = tar('-tvzf', archive).trim().split('\n')
check(
  lines.every((line) => /^[-d]/.test(line)),
  'holds something that is neither a file nor a folder',
)
check(
  lines.every((line) => /^(-rw-r--r--|drwxr-xr-x) 0\/0 /.test(line)),
  'has unexpected owners or permissions',
)
const names = tar('-tzf', archive).trim().split('\n')
check(
  names.every((name) => name.startsWith('nemux_talk/') && !name.split('/').includes('..')),
  'has something outside of nemux_talk/',
)
if (problems.length === 0) {
  const folder = mkdtempSync(join(dirname(archive), 'check-'))
  tar('-xzf', archive, '-C', folder.replaceAll('\\', '/'))
  const root = join(folder, 'nemux_talk')
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) =>
      join(item.parentPath, item.name)
        .slice(root.length + 1)
        .replaceAll('\\', '/'),
    )
  for (const name of files) {
    check(
      ALLOWED.some((pattern) => pattern.test(name)),
      `${name} does not belong into the archive`,
    )
    const text = readFileSync(join(root, name), 'latin1')
    for (const [pattern, what] of name.endsWith('.png') ? [] : FORBIDDEN)
      check(!pattern.test(text), `${name} holds ${what}`)
  }
  for (const name of REQUIRED) check(files.includes(name), `${name} is missing`)

  const info = readFileSync(join(root, 'appinfo/info.xml'), 'utf8')
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  check(info.includes('<id>nemux_talk</id>'), 'has another app id')
  check(info.includes(`<version>${version}</version>`), `is not version ${version}`)
  // The page names these files, so one that is missing means an empty window.
  for (const entry of Object.values(JSON.parse(readFileSync(join(root, 'web/vite-manifest.json'), 'utf8'))))
    for (const name of [entry.file, ...(entry.css ?? [])])
      check(files.includes(`web/${name}`), `web/${name} is missing`)
  // Every PHP file of the repository, byte for byte.
  const source = execFileSync('git', ['ls-files', 'apps/nextcloud-app'], { encoding: 'utf8' }).trim()
  for (const path of source.split('\n')) {
    const name = path.slice('apps/nextcloud-app/'.length)
    check(
      files.includes(name) && readFileSync(path).equals(readFileSync(join(root, name))),
      `${name} is not the file of the repository`,
    )
  }
  rmSync(folder, { recursive: true })
  if (problems.length === 0) console.log(`${archive}: ${files.length} files, version ${version}`)
}
for (const problem of problems) console.error(`${archive} ${problem}`)
process.exitCode = problems.length ? 1 : 0
