import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  root: path.join(__dirname, 'renderer'),
  plugins: [react()],
  base: './',
  build: {
    outDir: path.join(__dirname, 'out/renderer'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    include: ['@monaco-editor/react'],
  },
});
