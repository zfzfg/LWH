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
    // The bundle is loaded from disk by the webview, never over a network;
    // a single ~1.1 MB chunk is fine. The limit keeps real regressions
    // visible instead of a permanent warning in `pnpm check` (S06c, bumped S08).
    chunkSizeWarningLimit: 1280,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    // Let `tokens.css?raw` through to the contrast test (CSS is stubbed otherwise).
    css: { include: [/tokens\.css/] },
  },
});
