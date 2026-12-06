import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [react()],
    build: {
        outDir: 'dist',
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
});
