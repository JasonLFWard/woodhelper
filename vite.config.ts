import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative, because GitHub Pages serves the site from a folder named after the repository.
  base: './',
  plugins: [react()],
  test: { include: ['src/**/*.test.ts'] },
});
