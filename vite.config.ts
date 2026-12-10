import { fileURLToPath } from 'node:url';
import process from 'node:process';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

// https://vite.dev/config/ – options tailored for `tauri dev` / `tauri build`.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    'import.meta.env.LWH_VERSION': JSON.stringify(pkg.version),
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // Keep Rust compiler errors visible.
  clearScreen: false,
  server: {
    // Tauri expects a fixed port.
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/crates/**', '**/target/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    // Tauri webviews: WebView2 (Chromium) on Windows, WebKit on macOS/Linux.
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome120' : 'safari16',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    // Stable vendor groups (S14b): the bundle is loaded from disk, so this
    // is not about HTTP caching — it keeps every chunk small enough that
    // `chunkSizeWarningLimit` can guard growth again instead of sitting
    // 13 kB under a 1280 kB ceiling (S14). The mock backend and demo data
    // are separate dynamic chunks (B18) loaded only in the browser demo;
    // pdf-export stays lazy as before. (Vite 8/Rolldown: `codeSplitting`
    // groups replace the deprecated `manualChunks`.)
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /\/node_modules\/(react|react-dom|i18next|react-i18next)\//,
            },
            { name: 'editor-vendor', test: /\/node_modules\/@codemirror\// },
            {
              name: 'ui-vendor',
              test: /\/node_modules\/(radix-ui|@radix-ui|lucide-react|sonner|zustand)\//,
            },
            { name: 'tauri-vendor', test: /\/node_modules\/@tauri-apps\// },
          ],
        },
      },
    },
    // The initially loaded chunks are each below 512 kB after the split
    // (app chunk ~424 kB, S14b); the limit is set by the intentionally
    // lazy pdf-export chunk (~1.13 MB, only loaded on PDF export), so it
    // sits just above it instead of at the old single-chunk ceiling.
    chunkSizeWarningLimit: 1150,
  },
  test: {
    environment: 'jsdom',
    // jsdom environment once per worker instead of once per file (S14b):
    // still isolated module state per file, ~40% less environment setup.
    pool: 'vmThreads',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    // Let `tokens.css?raw` / `index.css?raw` through to the contrast and token tests (CSS is stubbed otherwise).
    css: { include: [/tokens\.css/, /index\.css/] },
  },
});
