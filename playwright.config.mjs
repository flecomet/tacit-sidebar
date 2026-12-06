import { defineConfig } from '@playwright/test';

// Extension tests share one Chromium profile per test, so they run one at a time.
export default defineConfig({
    testDir: 'e2e',
    workers: 1,
    timeout: 60000,
    expect: { timeout: 15000 },
    reporter: [['list']],
    outputDir: 'test-results',
    use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' },
    projects: [
        { name: 'offline', testMatch: 'offline.spec.mjs' },
        { name: 'live', testMatch: 'live.spec.mjs', timeout: 180000, use: { live: true } },
    ],
});
