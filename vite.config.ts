import { defineConfig } from 'vite';

// Tauri expects a fixed dev-server port and handles its own console output.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
  },
});
