import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The built SPA is served by the Laravel app from apps/api/public/app/.
export default defineConfig({
  plugins: [react()],
  base: '/app/',
  build: { outDir: '../api/public/app', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8000', '/auth': 'http://localhost:8000', '/sanctum': 'http://localhost:8000' } },
});
