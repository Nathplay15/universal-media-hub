import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { decryptText, encryptText } from '../direct/vault';
import { setSetting, settingsStore } from './store';
import { parseSubtitles, type Cue } from '../player/subs';
import { APP_VERSION } from './version';
import { tr } from '../i18n';

/**
 * Sous-titres OpenSubtitles.com quand le serveur n'en a pas. Chacun utilise sa propre clé d'API
 * (gratuite, créée sur opensubtitles.com → API consumers) ; le compte est facultatif mais donne plus
 * de téléchargements par jour. Tout passe directement du téléphone à OpenSubtitles.
 */
const API = 'https://api.opensubtitles.com/api/v1';

export interface OsResult {
  fileId: number;
  release: string;
  language: string;
  downloads: number;
  hearingImpaired: boolean;
  machine: boolean;
}

interface OsRaw {
  attributes: {
    language?: string;
    download_count?: number;
    release?: string;
    hearing_impaired?: boolean;
    ai_translated?: boolean;
    machine_translated?: boolean;
    files?: { file_id: number; file_name?: string }[];
  };
}

let token: { value: string; at: number } | null = null;

const headers = (auth?: string): Record<string, string> => ({
  'Api-Key': settingsStore.get().osApiKey.trim(),
  'User-Agent': `MediaHub v${/^\d/.test(APP_VERSION) ? APP_VERSION : '1.9'}`,
  Accept: 'application/json',
  ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
});

export const osConfigured = (): boolean => !!settingsStore.get().osApiKey.trim();

/** Codes ISO 639-1 de la langue préférée des sous-titres, puis l'anglais en secours */
export function osLanguages(): string {
  const pref = (settingsStore.get().subLang || 'fr').slice(0, 2).toLowerCase();
  return [...new Set([pref, 'en'])].join(',');
}

/** Paramètres de recherche : identifiants TMDB / IMDb du serveur, sinon titre et année */
export function osQuery(item: MediaItem, langs = osLanguages()): URLSearchParams {
  const q = new URLSearchParams();
  const ex = item.extra ?? {};
  const episode = item.type === 'episode';
  if (episode) {
    // Identifiant TMDB de l'épisode lui-même si le serveur le donne, sinon titre de la série + numéros
    if (ex.tmdbId) q.set('tmdb_id', String(ex.tmdbId));
    else q.set('query', item.seriesTitle ?? item.title);
    if (item.seasonNumber !== undefined) q.set('season_number', String(item.seasonNumber));
    if (item.episodeNumber !== undefined) q.set('episode_number', String(item.episodeNumber));
  } else if (ex.tmdbId) q.set('tmdb_id', String(ex.tmdbId));
  else if (ex.imdbId) q.set('imdb_id', String(ex.imdbId).replace(/^tt/, ''));
  else {
    q.set('query', item.title);
    if (item.year) q.set('year', String(item.year));
  }
  q.set('languages', langs);
  // L'API demande des paramètres triés par ordre alphabétique (sinon redirection)
  return new URLSearchParams([...q.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function parseResults(json: { data?: OsRaw[] }): OsResult[] {
  return (json.data ?? [])
    .flatMap((d) => {
      const a = d.attributes;
      const f = a.files?.[0];
      if (!f) return [];
      return [{ fileId: f.file_id, release: a.release || f.file_name || '?', language: a.language ?? '', downloads: a.download_count ?? 0, hearingImpaired: !!a.hearing_impaired, machine: !!(a.ai_translated || a.machine_translated) }];
    })
    .sort((a, b) => Number(a.machine) - Number(b.machine) || b.downloads - a.downloads);
}

export async function osSearch(item: MediaItem): Promise<OsResult[]> {
  if (!osConfigured()) throw new Error(tr("Ajoute ta clé d'API OpenSubtitles dans Réglages → Lecture"));
  const r = await httpText(`${API}/subtitles?${osQuery(item).toString()}`, { headers: headers(), timeoutMs: 15000 });
  if (r.status === 401 || r.status === 403) throw new Error(tr("Clé d'API OpenSubtitles refusée"));
  if (!r.ok) throw new Error(tr("OpenSubtitles indisponible (HTTP {0})", [r.status]));
  return parseResults(JSON.parse(r.text) as { data?: OsRaw[] });
}

async function login(): Promise<string | undefined> {
  const s = settingsStore.get();
  if (!s.osUser || !s.osPass) return undefined;
  if (token && Date.now() - token.at < 12 * 3600_000) return token.value;
  const r = await httpText(`${API}/login`, { method: 'POST', headers: { ...headers(), 'Content-Type': 'application/json' }, body: { username: s.osUser, password: await decryptText(s.osPass) }, timeoutMs: 15000 });
  if (!r.ok) throw new Error(tr("Connexion OpenSubtitles refusée (HTTP {0})", [r.status]));
  const t = (JSON.parse(r.text) as { token?: string }).token;
  if (!t) throw new Error(tr("Connexion OpenSubtitles refusée (HTTP {0})", [r.status]));
  token = { value: t, at: Date.now() };
  return t;
}

/** Télécharge un sous-titre et le renvoie prêt à afficher */
export async function osDownload(fileId: number): Promise<{ cues: Cue[]; remaining?: number }> {
  const auth = await login();
  const r = await httpText(`${API}/download`, { method: 'POST', headers: { ...headers(auth), 'Content-Type': 'application/json' }, body: { file_id: fileId, sub_format: 'srt' }, timeoutMs: 20000 });
  const j = (r.text ? JSON.parse(r.text) : {}) as { link?: string; remaining?: number; message?: string };
  if (r.status === 406 || (r.status === 429 && !j.link)) throw new Error(j.message || tr("Quota de téléchargements OpenSubtitles atteint pour aujourd'hui"));
  if (!r.ok || !j.link) throw new Error(j.message || tr("OpenSubtitles indisponible (HTTP {0})", [r.status]));
  const f = await httpText(j.link, { timeoutMs: 20000 });
  if (!f.ok) throw new Error(tr("OpenSubtitles indisponible (HTTP {0})", [f.status]));
  const cues = parseSubtitles(f.text, 'srt');
  if (!cues.length) throw new Error(tr("Fichier de sous-titres illisible"));
  return { cues, remaining: j.remaining };
}

/** Enregistre le compte (mot de passe chiffré sur l'appareil) et vérifie la clé */
export async function osSaveAccount(apiKey: string, user: string, pass: string): Promise<string> {
  setSetting('osApiKey', apiKey.trim());
  setSetting('osUser', user.trim());
  if (pass) setSetting('osPass', await encryptText(pass));
  if (!user.trim()) setSetting('osPass', '');
  token = null;
  const r = await httpText(`${API}/infos/formats`, { headers: headers(), timeoutMs: 15000 });
  if (r.status === 401 || r.status === 403) throw new Error(tr("Clé d'API OpenSubtitles refusée"));
  if (!r.ok) throw new Error(tr("OpenSubtitles indisponible (HTTP {0})", [r.status]));
  if (user.trim()) await login();
  return user.trim() ? tr("Compte {0} connecté", [user.trim()]) : tr("Clé d'API valide");
}
