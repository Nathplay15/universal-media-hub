import Hls, { type Loader, type LoaderCallbacks, type LoaderConfiguration, type LoaderContext, type LoaderStats } from 'hls.js';
import { CapacitorHttp } from '@capacitor/core';

/**
 * Chargeur hls.js qui passe par la couche HTTP native.
 *
 * L'app tourne en https://localhost : un serveur qui n'autorise pas cette origine (CORS, ex. Audiobookshelf)
 * ou qui ne parle que http sur le réseau local bloquerait les requêtes de la WebView. Le natif n'a ni l'une
 * ni l'autre de ces restrictions.
 */
export function nativeLoader(headers: Record<string, string> = {}) {
  return class NativeLoader implements Loader<LoaderContext> {
    context: LoaderContext | null = null;
    stats: LoaderStats = new (Hls.DefaultConfig.loader as unknown as new (c: unknown) => { stats: LoaderStats })(Hls.DefaultConfig).stats;
    private aborted = false;
    constructor(_config?: unknown) {}
    destroy() { this.abort(); }
    abort() { this.aborted = true; this.stats.aborted = true; }
    load(context: LoaderContext, config: LoaderConfiguration, cb: LoaderCallbacks<LoaderContext>) {
      this.context = context;
      const st = this.stats;
      st.loading.start = performance.now();
      const binary = context.responseType === 'arraybuffer';
      const h = { ...headers };
      if (context.rangeEnd) h.Range = `bytes=${context.rangeStart ?? 0}-${context.rangeEnd - 1}`;
      CapacitorHttp.request({ url: context.url, method: 'GET', headers: h, responseType: binary ? 'arraybuffer' : 'text', connectTimeout: config.loadPolicy?.maxTimeToFirstByteMs || 20000, readTimeout: config.loadPolicy?.maxLoadTimeMs || 60000 })
        .then((r) => {
          if (this.aborted) return;
          st.loading.first = st.loading.end = performance.now();
          if (r.status < 200 || r.status >= 300) return cb.onError({ code: r.status, text: `HTTP ${r.status}` }, context, null, st);
          let data: string | ArrayBuffer = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
          if (binary) {
            const bin = atob(String(r.data).replace(/^data:[^,]*,/, ''));
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            data = bytes.buffer;
          }
          st.loaded = st.total = binary ? (data as ArrayBuffer).byteLength : (data as string).length;
          cb.onSuccess({ url: r.url || context.url, data }, st, context, null);
        })
        .catch((e: Error) => !this.aborted && cb.onError({ code: 0, text: e.message }, context, null, st));
    }
  };
}
