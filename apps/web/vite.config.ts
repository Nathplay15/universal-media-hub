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

/** Tout ce qu'il faut au démarrage est demandé d'un coup, au lieu d'attendre que chaque fichier réclame le suivant */
const preload = () => ({
  name: 'preload',
  transformIndexHtml: {
    order: 'post' as const,
    handler(_html: string, ctx: { bundle?: Record<string, unknown> }) {
      const files = Object.values(ctx.bundle ?? {}) as { type: string; name?: string; fileName: string; imports?: string[]; viteMetadata?: { importedCss: Set<string> } }[];
      const boot = files.find((f) => f.type === 'chunk' && f.name === 'boot');
      if (!boot) return [];
      const tag = (attrs: Record<string, string | boolean>) => ({ tag: 'link', attrs: { ...attrs, crossorigin: true }, injectTo: 'head' as const });
      return [
        ...[...(boot.viteMetadata?.importedCss ?? [])].map((c) => tag({ rel: 'stylesheet', href: `/${c}` })),
        ...[boot.fileName, ...(boot.imports ?? [])].map((f) => tag({ rel: 'modulepreload', href: `/${f}` })),
      ];
    },
  },
});

export default defineConfig({
  plugins: [react(), archive(), preload()],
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
