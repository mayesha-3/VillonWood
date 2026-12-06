import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backendTarget = process.env.BACKEND_URL || 'http://127.0.0.1:3001';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true
      }
    }
  },
  preview: {
    port: 4173,
    host: true,
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true
      }
    }
  },
  resolve: {
    dedupe: ['react', 'react-dom']
  }
});
