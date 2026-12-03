const { defineConfig } = require('@playwright/test');

const chromium = process.env.EJ_CHROMIUM;
module.exports = defineConfig({
  testDir: __dirname,
  timeout: 120000,
  workers: 2,
  use: { baseURL: 'http://localhost:8765' },
  webServer: {
    command: 'python3 -m http.server 8765 --bind 127.0.0.1 --directory ..',
    url: 'http://localhost:8765',
    stderr: 'ignore',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: chromium ? { executablePath: chromium } : {} } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
