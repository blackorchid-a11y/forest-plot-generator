import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { alias } from './vite.alias.mts';

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          // Spreadsheets are parsed in their own process; see src/worker.
          'spreadsheet-worker': resolve('src/worker/spreadsheet.ts')
        }
      }
    }
  },
  preload: {
    build: {
      // A sandboxed preload script has to be a single CommonJS file.
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias },
    plugins: [react()],
    worker: { format: 'es' },
    build: {
      rollupOptions: { input: { index: resolve('src/renderer/index.html') } },
      // Fonts are fetched as files, both by the page and by the exporter.
      assetsInlineLimit: 0
    }
  }
});
