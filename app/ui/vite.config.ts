import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Forge serves the built files from ui/dist with relative paths.
export default defineConfig({
  base: './',
  plugins: [react()],
  // One React: a package that resolves up to ../node_modules must not pull in the backend's React 18.
  resolve: { dedupe: ['react', 'react-dom'] },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500 },
});
