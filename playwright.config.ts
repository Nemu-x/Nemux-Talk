import { defineConfig, devices } from '@playwright/test'

const chromium = {
  ...devices['Desktop Chrome'],
  // The full browser; the small headless build has no notifications.
  channel: 'chromium',
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
}

/** Needs the server of scripts/ci/nextcloud.sh. One worker, because the tests share its users. */
export default defineConfig({
  testDir: 'tests/e2e',
  // The pictures come from the runner of CI, so there is one of each.
  snapshotPathTemplate: 'tests/visual/{arg}{ext}',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost',
    locale: 'en-GB',
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Starts its browsers by itself, because every call is between two different ones.
    { name: 'interop', testMatch: 'audio.spec.ts' },
    { name: 'chromium', testIgnore: ['audio.spec.ts', 'visual.spec.ts'], use: chromium },
    { name: 'visual', testMatch: 'visual.spec.ts', use: chromium },
    { name: 'firefox', testMatch: /(app|groups)\.spec\.ts/, use: devices['Desktop Firefox'] },
    { name: 'webkit', testMatch: /(app|groups)\.spec\.ts/, use: devices['Desktop Safari'] },
    { name: 'android', testMatch: /(app|groups)\.spec\.ts/, use: devices['Pixel 7'] },
    { name: 'iphone', testMatch: /(app|groups)\.spec\.ts/, use: devices['iPhone 15'] },
  ],
})
