import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/ui',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true },
  webServer: { command: 'node scripts/dev.mjs', url: 'http://127.0.0.1:5173', reuseExistingServer: false },
  reporter: 'list'
});
