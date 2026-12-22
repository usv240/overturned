// Local preview of every screen with a stand-in bridge (preview/bridge-mock.ts).
// Not part of the Forge build. Run: npm run preview:local, then open
// http://localhost:5179/?tab=health&theme=dark
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: { '@forge/bridge': fileURLToPath(new URL('./preview/bridge-mock.ts', import.meta.url)) },
  },
  server: { port: 5179, strictPort: true, fs: { allow: ['..', '../..'] } },
});
