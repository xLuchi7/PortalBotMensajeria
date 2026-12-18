import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// El frontend vive en client/ y se compila a client/dist, que sirve Express
// (index.js). En desarrollo, `npm run dev:client` levanta Vite en :5180 y le
// pasa /api y /shopify al servidor de Node (`npm run dev`, puerto PORT o 3100).
const API = `http://localhost:${process.env.PORT || 3100}`;

export default defineConfig({
  root: 'client',
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5180,
    strictPort: true, // puerto fijo: se corre junto a otros proyectos y si está ocupado falla en vez de correrse a otro
    proxy: {
      '/api': API,
      '/shopify': API,
      '/meta/callback': API,
      '/mercadopago/callback': API,
      '/plantillas': API,
      '/favicon.svg': API,
      '/favicon-': API,
      '/apple-touch-icon.png': API,
      '/icon-': API,
      '/brand': API,
    },
  },
});
