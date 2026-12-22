import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';

/** Lecteur d'archives RAR et 7z : son programme et son module doivent garder leurs noms et rester côte à côte */
const archive = () => {
  const dir = createRequire(import.meta.url).resolve('libarchive.js').replace(/[^/\\]+$/, '');
  const files = ['worker-bundle.js', 'libarchive.wasm'];
  return {
    name: 'archive',
    generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: Uint8Array }) => void }) {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `archive/${f}`, source: readFileSync(dir + f) });
    },
  };
};

export default defineConfig({
  plugins: [react(), archive()],
  resolve: {
    alias: {
      // Les types partagés sont lus directement depuis les sources (pas d'étape de build séparée)
      '@umh/types': fileURLToPath(new URL('../../packages/types/src/index.ts', import.meta.url)),
    },
  },
  server: { port: 5173, host: true },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: { react: ['react', 'react-dom'], hls: ['hls.js'] },
      },
    },
  },
});
