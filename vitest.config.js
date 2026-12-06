import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: './src/test/setupTests.js',
        // Playwright specs run through playwright.config.mjs.
        exclude: [...configDefaults.exclude, 'e2e/**'],
        // Node 25+ defines its own localStorage global, which hides the jsdom one.
        execArgv: ['--no-experimental-webstorage'],
        alias: {
            '@': import.meta.dirname + '/src',
        },
    },
});
