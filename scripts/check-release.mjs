// The rules for a release, see docs/releasing.md. Runs for a tag before anything is published.
//   node scripts/check-release.mjs v0.1.0-alpha.2
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const tag = process.argv[2] ?? ''
const problems = []
const need = (good, text) => good || problems.push(text)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '')

const [, version, kind] = /^v(\d+\.\d+\.\d+(?:-(alpha|beta)\.\d+)?)$/.exec(tag) ?? []
need(version, `"${tag}" is neither a stable version nor an alpha or beta`)
need(JSON.parse(read('package.json')).version === version, 'The tag does not match package.json')
need(read('CHANGELOG.md').includes(`\n## [${version}]`), `CHANGELOG.md has no section for ${version}`)

/** Files where a mistake can give access to something. Each one that changed has to be in the review. */
const SENSITIVE = [
  /^apps\/nextcloud-app\/(appinfo|lib|js|templates)\//,
  /^apps\/web\/src\/sw\.ts$/,
  /^packages\/(auth|notifications|signaling)\/src\//,
  /^packages\/talk-api\/src\/http\.ts$/,
  /^deploy\//,
]
const reviewFile = `docs/security/review-${version}.md`
const review = read(reviewFile)
need(review, `${reviewFile} is missing`)
const previous = git('tag', '--merged', 'HEAD', '--sort=-creatordate', 'v*')
  .split('\n')
  .find((name) => name && name !== tag)
if (previous && review) {
  const changed = git('diff', '--name-only', previous, 'HEAD').split('\n')
  for (const file of changed.filter((name) => SENSITIVE.some((pattern) => pattern.test(name))))
    need(
      review.includes(file.split('/').pop()),
      `${reviewFile} does not mention ${file}, changed since ${previous}`,
    )
}
need(
  /^Release approved by the owner: yes, \d{4}-\d{2}-\d{2}/m.test(review),
  `${reviewFile} has no approval of the owner`,
)

if (version && !kind) {
  // A stable version also waits for the owner in the GitHub environment "app-store".
  const acceptanceFile = `docs/testing/acceptance-${version}.md`
  const acceptance = read(acceptanceFile)
  need(acceptance.includes('- [x]'), `${acceptanceFile} is missing: tests by people on real devices`)
  need(!acceptance.includes('- [ ]'), `${acceptanceFile} has steps that nobody has done`)
  need(process.env.SIGN_RELEASES === 'true', 'A stable version has to be signed, see docs/releasing.md')
}

for (const problem of problems) console.error(problem)
if (problems.length) process.exit(1)
console.log(`${tag}: ${kind ?? 'stable'}, compared with ${previous ?? 'nothing'}`)
