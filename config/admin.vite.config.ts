import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  root: fileURLToPath(new URL('../admin', import.meta.url)),
  plugins: [vue()],
  build: {
    outDir: fileURLToPath(new URL('../dist-admin', import.meta.url)),
    emptyOutDir: true,
    target: 'es2020',
  },
  server: {
    host: '127.0.0.1', port: 5174,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8789', changeOrigin: false },
      '/media': { target: 'http://127.0.0.1:8789', changeOrigin: false },
    },
  },
});
