/* Télévision en différé (« replay » des abonnements IPTV) : adresses des programmes déjà diffusés. */

export interface Catchup {
  /** default : modèle complet ; append : ajouté à l'adresse ; shift : ?utc= ; flussonic ; xc : Xtream Codes */
  type: 'default' | 'append' | 'shift' | 'flussonic' | 'xc';
  source?: string;
  days: number;
}

/** Attributs d'une chaîne dans la playlist (catchup, catchup-source, catchup-days, timeshift, tvg-rec) */
export function parseCatchup(attr: (name: string) => string | undefined, fallback?: Catchup): Catchup | undefined {
  const raw = (attr('catchup') ?? attr('catchup-type'))?.toLowerCase();
  const source = attr('catchup-source');
  const days = parseInt(attr('catchup-days') ?? attr('timeshift') ?? attr('tvg-rec') ?? '', 10);
  if (raw === 'none' || raw === '0' || days === 0) return undefined;
  if (!raw && !source && !(days > 0)) return undefined;
  const type: Catchup['type'] =
    raw === 'append' ? 'append'
    : raw === 'shift' || raw === 'timeshift' ? 'shift'
    : raw === 'flussonic' || raw === 'flussonic-hls' || raw === 'flussonic-ts' || raw === 'fs' ? 'flussonic'
    : raw === 'xc' ? 'xc'
    : source ? (/^https?:/i.test(source) ? 'default' : 'append')
    : fallback?.type ?? 'shift';
  return { type, source: source ?? fallback?.source, days: days > 0 ? days : fallback?.days ?? 7 };
}

const p2 = (n: number) => String(n).padStart(2, '0');

/** Identifiants Xtream contenus dans l'adresse d'une chaîne : http://hôte/live/nom/passe/123.ts */
export function xtreamParts(url: string): { base: string; user: string; pass: string; id: string; ext: string } | null {
  const m = url.match(/^(https?:\/\/[^/]+)\/(?:live\/)?([^/?]+)\/([^/?]+)\/(\d+)(?:\.(\w+))?(?:\?.*)?$/i);
  return m ? { base: m[1], user: m[2], pass: m[3], id: m[4], ext: m[5] ?? 'ts' } : null;
}

/** Variables d'un modèle : {utc}, ${start}, {Y}-{m}-{d}, {duration:60}, {offset:1}… */
function fill(tpl: string, start: number, stop: number, now: number): string {
  const d = new Date(start * 1000);
  const e = new Date(stop * 1000);
  const parts = (x: Date): Record<string, string> => ({ Y: String(x.getFullYear()), m: p2(x.getMonth() + 1), d: p2(x.getDate()), H: p2(x.getHours()), M: p2(x.getMinutes()), S: p2(x.getSeconds()) });
  const num: Record<string, number> = { utc: start, start, lutc: now, now, timestamp: now, utcend: stop, end: stop, duration: stop - start, offset: now - start };
  return tpl.replace(/\$?\{(\w+)(?::([^}]+))?\}/g, (all, name: string, arg?: string) => {
    if (name in num && !arg) return String(num[name]);
    if (arg && /^\d+$/.test(arg) && (name === 'duration' || name === 'offset')) return String(Math.max(1, Math.round(num[name] / parseInt(arg, 10))));
    // {utc:YmdHMS} : date écrite selon le modèle
    if (arg) return name in num ? arg.replace(/[YmdHMS]/g, (c) => parts(name === 'utcend' || name === 'end' ? e : name === 'utc' || name === 'start' ? d : new Date(now * 1000))[c]) : all;
    return parts(d)[name] ?? all;
  });
}

/** Adresse du programme (secondes UTC) ; `serverOffset` : décalage horaire du serveur Xtream, en secondes */
export function catchupUrl(url: string, c: Catchup, start: number, stop: number, now: number, serverOffset = 0): string | null {
  switch (c.type) {
    case 'default':
      return c.source ? fill(c.source, start, stop, now) : null;
    case 'append':
      return c.source ? url + fill(c.source, start, stop, now) : null;
    case 'shift':
      return `${url}${url.includes('?') ? '&' : '?'}utc=${start}&lutc=${now}`;
    case 'flussonic': {
      const [path, q] = url.split('?');
      const dur = stop - start;
      const base = path.replace(/\/[^/]*$/, '');
      const file = path.slice(base.length + 1);
      const name = /mpegts$|\.ts$/i.test(file) || !file ? `timeshift_abs-${start}.ts` : `${/^mono/i.test(file) ? 'mono' : /^video/i.test(file) ? 'video' : 'index'}-${start}-${dur}.m3u8`;
      return `${base}/${name}${q ? `?${q}` : ''}`;
    }
    case 'xc': {
      const x = xtreamParts(url);
      if (!x) return null;
      const t = new Date((start + serverOffset) * 1000);
      const stamp = `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}:${p2(t.getUTCHours())}-${p2(t.getUTCMinutes())}`;
      return `${x.base}/timeshift/${x.user}/${x.pass}/${Math.max(1, Math.ceil((stop - start) / 60))}/${stamp}/${x.id}.${x.ext === 'm3u8' ? 'm3u8' : 'ts'}`;
    }
  }
}
