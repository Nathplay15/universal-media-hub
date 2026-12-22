import { httpText } from '../direct/http';
import { langCode } from '../i18n';

/**
 * Traduction des paroles (karaoké) : service de traduction public de Google, sans clé.
 * Les lignes partent en un seul envoi ; le résultat est gardé sur le téléphone pour ce morceau.
 */
const KEY = 'umh_lyrics_tr';
type Cache = Record<string, { at: number; lines: string[] }>;

function readCache(): Cache {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Cache;
  } catch {
    return {};
  }
}

/** Lit la réponse du service : segments [traduit, original…], puis la langue détectée en [2] */
export function parseGtx(text: string): { out: string; src: string } {
  const data = JSON.parse(text) as [[string, string][] | null, unknown, string];
  const out = (data[0] ?? []).map((seg) => seg[0] ?? '').join('');
  return { out, src: typeof data[2] === 'string' ? data[2] : '' };
}

/** Un envoi au service de traduction : texte traduit (mêmes retours à la ligne) et langue détectée */
export async function gtx(body: string, to: string): Promise<{ out: string; src: string }> {
  const r = await httpText(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&dt=t`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    rawBody: `q=${encodeURIComponent(body)}`,
    timeoutMs: 15000,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parseGtx(r.text);
}

/** null : déjà dans ta langue. Lève une erreur si le service ne répond pas. */
export async function translateLines(trackId: string, lines: string[], to = langCode): Promise<string[] | null> {
  const id = `${trackId}:${to}`;
  const cache = readCache();
  if (cache[id]) return cache[id].lines.length ? cache[id].lines : null;
  // Les lignes vides (♪) restent vides ; un séparateur sûr garde l'alignement ligne à ligne
  const body = lines.map((l) => l.trim() || '…').join('\n');
  const { out, src } = await gtx(body, to);
  let res: string[] | null = null;
  if (src.slice(0, 2) !== to.slice(0, 2)) {
    const parts = out.split('\n');
    res = lines.map((l, i) => (l.trim() ? (parts[i] ?? '').trim() : ''));
  }
  const next: Cache = { ...cache, [id]: { at: Date.now(), lines: res ?? [] } };
  // 60 morceaux au plus
  const keys = Object.keys(next).sort((a, b) => next[b].at - next[a].at);
  for (const k of keys.slice(60)) delete next[k];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* stockage plein : pas de cache */
  }
  return res;
}
