import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { toFirefoxManifest } from './scripts/firefox-manifest.mjs';

// Replaces the Chrome manifest that Vite copies from public/.
const firefoxManifest = () => ({
    name: 'firefox-manifest',
    generateBundle() {
        const manifest = JSON.parse(readFileSync(import.meta.dirname + '/public/manifest.json', 'utf8'));
        this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(toFirefoxManifest(manifest), null, 4) + '\n' });
    },
});

export default defineConfig(({ mode }) => ({
    plugins: [react(), mode === 'firefox' && firefoxManifest()],
    build: {
        outDir: mode === 'firefox' ? 'dist-firefox' : 'dist',
        emptyOutDir: true,
        rolldownOptions: {
            input: {
                sidepanel: import.meta.dirname + '/src/sidepanel/index.html',
                background: import.meta.dirname + '/src/background/index.js',
                content: import.meta.dirname + '/src/content/index.js',
            },
            output: {
                entryFileNames: 'assets/[name].js',
                chunkFileNames: 'assets/[name].js',
                assetFileNames: 'assets/[name].[ext]',
            },
        },
    },
}));
