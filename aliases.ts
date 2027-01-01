import { fileURLToPath } from 'node:url'

const names = ['shared', 'auth', 'talk-api', 'signaling', 'call-engine', 'notifications'] as const

export const aliases: Record<string, string> = Object.fromEntries(
  names.map((name) => [
    `@nemux/${name}`,
    fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url)),
  ]),
)
