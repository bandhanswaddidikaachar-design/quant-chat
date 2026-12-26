import { defineConfig, devices } from '@playwright/test'

/**
 * Expects a local API on QC_API_URL and a bundle built against it (`pnpm build:web`).
 * The bundle is served by wrangler so the SPA fallback and the CSP match the deployed Worker.
 */
export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results',
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://127.0.0.1:4173',
    actionTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command:
      'pnpm --dir ../api exec wrangler dev -c ../client/wrangler.web.jsonc --ip 127.0.0.1 --port 4173 --inspector-port 9230',
    cwd: '../..',
    url: 'http://127.0.0.1:4173',
    timeout: 120_000
  }
})
