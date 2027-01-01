import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'
import { aliases } from './aliases'

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: aliases },
  define: { __APP_VERSION__: '"test"', __BUILD_COMMIT__: '"test"' },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'apps/web/src/**/*.{ts,vue}'],
      reporter: ['text-summary', 'json-summary', 'lcov'],
    },
  },
})
