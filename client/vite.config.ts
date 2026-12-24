import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Vite config.
 *
 * In development, we proxy /api and /socket.io to the Express server so the
 * browser sees ONE origin (http://localhost:5173) and cookie auth just works.
 * In production, Express serves the built client itself, so no proxy is needed.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      // Socket.IO: proxy both the polling endpoint and the WebSocket upgrade.
      '/socket.io': { target: 'http://localhost:3000', ws: true },
    },
  },
  build: { outDir: 'dist' },
});
