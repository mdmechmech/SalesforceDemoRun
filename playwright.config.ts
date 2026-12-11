import { defineConfig, devices } from '@playwright/test';
import path from 'path';

// Même chemin que AUTH_FILE dans auth.setup.ts
const AUTH_FILE = path.join(__dirname, 'playwright', '.auth', 'salesforce.json');

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [['html'], ['github']] : [['list'], ['html']],

  use: {
    trace: 'on-first-retry',
  },

  projects: [
    {
      name: 'setup',
      testMatch: '**/auth.setup.ts',
    },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        storageState: AUTH_FILE, // ← la ligne qui manquait
      },
      dependencies: ['setup'],
      testIgnore: '**/auth.setup.ts',
    },
  ],
});