import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Uses the installed Edge, so no browser download is needed.
  use: { baseURL: 'http://localhost:5199', channel: 'msedge' },
  webServer: { command: 'npm run dev -- --port 5199 --strictPort', url: 'http://localhost:5199' },
});
