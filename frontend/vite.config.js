import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Development: the React app runs on http://localhost:5173 and /api is proxied to the Express backend,
// so the session cookie stays same-origin and no CORS setup is needed.
// Production: `npm run build` writes dist/, which the backend serves (see backend/server.js).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const target = env.VITE_PROXY_TARGET || 'http://localhost:5000';
  return {
    plugins: [react()],
    base: '/',
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target, changeOrigin: false } },
    },
    preview: { port: 4173, proxy: { '/api': { target, changeOrigin: false } } },
    build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  };
});
