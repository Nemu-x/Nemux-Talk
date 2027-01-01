// Builds build/nemux_talk.tar.gz from apps/nextcloud-app and dist/web. Needs GNU tar.
// With --pack-only it packs the folder from the last time, which has been signed since.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const stage = `${root}/build/nemux_talk`
const { version } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'))
const declared = /<version>([^<]+)<\/version>/.exec(
  readFileSync(`${root}/apps/nextcloud-app/appinfo/info.xml`, 'utf8'),
)?.[1]
if (declared !== version) throw new Error(`info.xml has version ${declared}, package.json has ${version}`)
if (!process.argv.includes('--pack-only')) assemble()

const time = execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8' }).trim()
// Same input, same archive: order, owner and time do not depend on the machine.
execFileSync(
  'tar',
  [
    '--sort=name',
    '--owner=0',
    '--group=0',
    '--numeric-owner',
    '--mode=u=rwX,go=rX',
    `--mtime=@${time}`,
    '--use-compress-program=gzip -n -9',
    '-cf',
    'nemux_talk.tar.gz',
    'nemux_talk',
  ],
  { cwd: `${root}/build`, stdio: 'inherit' },
)
console.log(`build/nemux_talk.tar.gz, version ${version}`)

function assemble() {
  if (!existsSync(`${root}/dist/web/worker.js`)) throw new Error('Run "npm run build" first')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  cpSync(`${root}/apps/nextcloud-app`, stage, { recursive: true })
  for (const name of ['assets', 'icons', 'worker.js', 'vite-manifest.json']) {
    cpSync(`${root}/dist/web/${name}`, `${stage}/web/${name}`, { recursive: true })
  }
  for (const name of ['CHANGELOG.md', 'THIRD_PARTY_NOTICES.md']) cpSync(`${root}/${name}`, `${stage}/${name}`)
  writeFileSync(`${stage}/web/LICENSES.txt`, licenses())
}

/** The bundle contains these packages, and their licences ask for the notice to come along. */
function licenses() {
  const { packages } = JSON.parse(readFileSync(`${root}/package-lock.json`, 'utf8'))
  const parts = []
  for (const [path, info] of Object.entries(packages)) {
    if (path === '' || info.dev || info.optional || info.peer) continue
    const folder = `${root}/${path}`
    if (!existsSync(folder)) continue
    const file = readdirSync(folder).find((name) => /^licen[cs]e/i.test(name))
    const text = file
      ? readFileSync(`${folder}/${file}`, 'utf8').trim()
      : `Licence: ${info.license ?? 'see the package'}`
    parts.push(`${path.split('node_modules/').pop()} ${info.version}\n\n${text}`)
  }
  return `${parts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`
}
