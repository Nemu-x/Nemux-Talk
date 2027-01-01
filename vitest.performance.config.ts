import { defineConfig } from 'vitest/config'
import { aliases } from './aliases'

export default defineConfig({
  resolve: { alias: aliases },
  test: {
    environment: 'jsdom',
    include: ['tests/performance/**/*.test.ts'],
    testTimeout: 60_000,
    fileParallelism: false,
  },
})
