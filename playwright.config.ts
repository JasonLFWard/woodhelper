import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // Uses the installed Edge, so no browser download is needed.
  use: { baseURL: 'http://localhost:5199', channel: 'msedge' },
  // Tests the production build: Vite allows only one dev server per project, and
  // yours may be running.
  webServer: { command: 'npm run build && npm run preview -- --port 5199 --strictPort', url: 'http://localhost:5199' },
});
