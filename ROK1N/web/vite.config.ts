import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev-Server leitet API/WebSocket an den lokalen RØK1N-Agenten weiter.
const target = process.env.ROK1N_URL ?? 'http://127.0.0.1:47800';

export default defineConfig({
  plugins: [react()],
  base: '/',
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 600, assetsInlineLimit: 0 },
  server: { proxy: { '/api': target, '/ws': { target, ws: true } } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'] },
});
