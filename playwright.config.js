import { defineConfig } from '@playwright/test';
const port = process.env.PORT || '5173';
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './tests/ui',
  use: { baseURL, headless: true },
  webServer: { command: 'node scripts/dev.mjs', url: baseURL, reuseExistingServer: false },
  reporter: 'list'
});
