import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_TARGET = process.env.VITE_DEV_API_TARGET ?? 'http://localhost:3000';

// Dev is same-origin too: Vite proxies the API and Socket.IO (spec 12.2).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/socket.io': { target: API_TARGET, ws: true, changeOrigin: false },
    },
  },
  build: {
    sourcemap: true,
    // Raw size only warns; the real budget is < 300 KB gzip for the initial JS (spec 10.2).
    chunkSizeWarningLimit: 800,
  },
});
