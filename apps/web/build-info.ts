import { execSync } from 'node:child_process'
import pkg from '../../package.json' with { type: 'json' }

function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 12)
  try {
    return execSync('git rev-parse --short=12 HEAD').toString().trim()
  } catch {
    return 'unknown'
  }
}

export const define = {
  __APP_VERSION__: JSON.stringify(pkg.version),
  __BUILD_COMMIT__: JSON.stringify(commit()),
}
