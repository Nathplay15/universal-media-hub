import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { getItem } from '../direct/engine';
import { createStore, settingsStore } from './store';
import { tr } from '../i18n';

/**
 * Animés : la fiche AniList sert de repère (sans compte), l'avancement part vers AniList et/ou MyAnimeList si
 * l'utilisateur les a connectés, et Jikan (base MyAnimeList) dit quels épisodes sont hors de l'histoire.
 */
export interface AniEntry {
  id: number;
  idMal?: number;
  episodes?: number;
  year?: number;
}

const cfg = () => settingsStore.get();
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

/** Une série animée japonaise : genre ou bibliothèque « anime », ou animation avec un titre d'origine japonais */
export function isAnime(show: MediaItem): boolean {
  const g = (show.genres ?? []).join(' ').toLowerCase();
  return /\banim[eé]s?\b/.test(g) || /\banim[eé]s?\b/i.test(show.libraryName ?? '') || (/animation|animaci|anima[cç]|zeichentrick/.test(g) && CJK.test(show.originalTitle ?? ''));
}

export async function anilist<T>(query: string, variables: Record<string, unknown>, token?: string): Promise<T> {
  const r = await httpText('https://graphql.anilist.co', { method: 'POST', body: { query, variables }, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, timeoutMs: 15000 });
  if (r.status === 401 || (r.status === 400 && /invalid token/i.test(r.text))) throw new Error(tr("AniList : connexion expirée, reconnecte-toi"));
  if (!r.ok) throw new Error(`AniList : HTTP ${r.status}`);
  return (JSON.parse(r.text) as { data: T }).data;
}

interface RawMedia { id: number; idMal?: number | null; episodes?: number | null; format?: string | null; startDate?: { year?: number | null }; relations?: { edges?: { relationType: string; node: { id: number; type: string; format?: string | null } }[] } }
const FIELDS = 'id idMal episodes format startDate{year} relations{edges{relationType node{id type format}}}';
const TV = new Set(['TV', 'TV_SHORT', 'ONA']);

/** Saisons d'une série dans l'ordre (AniList a une fiche par saison, reliées par « suite ») */
async function loadChain(show: MediaItem): Promise<AniEntry[]> {
  const search = show.originalTitle && CJK.test(show.originalTitle) ? show.originalTitle : show.title;
  const find = async (s: string) => (await anilist<{ Page: { media: RawMedia[] } }>(`query($s:String){Page(perPage:6){media(search:$s,type:ANIME){${FIELDS}}}}`, { s })).Page.media.filter((m) => TV.has(m.format ?? ''));
  let hits = await find(search);
  if (!hits.length && search !== show.title) hits = await find(show.title);
  // Même année de début, sinon la plus ancienne (première saison)
  let cur: RawMedia | undefined = hits.find((m) => show.year && m.startDate?.year === show.year) ?? [...hits].sort((a, b) => (a.startDate?.year ?? 9999) - (b.startDate?.year ?? 9999))[0];
  const chain: AniEntry[] = [];
  const seen = new Set<number>();
  while (cur && !seen.has(cur.id) && chain.length < 15) {
    seen.add(cur.id);
    chain.push({ id: cur.id, idMal: cur.idMal ?? undefined, episodes: cur.episodes ?? undefined, year: cur.startDate?.year ?? undefined });
    const next: number | undefined = cur.relations?.edges?.find((e) => e.relationType === 'SEQUEL' && e.node.type === 'ANIME' && TV.has(e.node.format ?? ''))?.node.id;
    cur = next ? (await anilist<{ Media: RawMedia }>(`query($id:Int){Media(id:$id){${FIELDS}}}`, { id: next })).Media : undefined;
  }
  return chain;
}

const chains = createStore<Record<string, { at: number; chain: AniEntry[] }>>('umh_anime_ids', {}, false);
const running = new Map<string, Promise<AniEntry[]>>();

export async function animeChain(show: MediaItem): Promise<AniEntry[]> {
  const c = chains.get()[show.id];
  if (c && Date.now() - c.at < 14 * 86400_000) return c.chain;
  let p = running.get(show.id);
  if (!p) {
    p = loadChain(show).then((chain) => {
      chains.set((all) => Object.fromEntries(Object.entries({ ...all, [show.id]: { at: Date.now(), chain } }).sort((a, b) => b[1].at - a[1].at).slice(0, 200)));
      return chain;
    });
    running.set(show.id, p);
    void p.catch(() => {}).finally(() => running.delete(show.id));
  }
  return p;
}

/**
 * Fiche et numéro d'épisode qui correspondent à « saison, épisode » du serveur. Une saison du serveur peut couvrir
 * plusieurs fiches (deux parties), ou toute la série être rangée en saison 1 avec des numéros qui se suivent.
 */
export function place(chain: AniEntry[], season: number, episode: number): { entry: AniEntry; episode: number } | null {
  if (season < 1 || episode < 1) return null;
  let i = season - 1;
  let n = episode;
  while (i < chain.length) {
    const max = chain[i].episodes;
    if (!max || n <= max) return { entry: chain[i], episode: n };
    n -= max;
    i++;
  }
  return null;
}

/* ------------------------------------------------- Épisodes hors de l'histoire */

export type EpisodeKind = 'filler' | 'recap';
const fillers = createStore<Record<string, { at: number; e: Record<number, EpisodeKind> }>>('umh_anime_filler', {}, false);

async function loadFiller(malId: number): Promise<Record<number, EpisodeKind>> {
  const c = fillers.get()[malId];
  if (c && Date.now() - c.at < 14 * 86400_000) return c.e;
  const out: Record<number, EpisodeKind> = {};
  for (let page = 1; page <= 15; page++) {
    const r = await httpText(`https://api.jikan.moe/v4/anime/${malId}/episodes?page=${page}`, { headers: { Accept: 'application/json' }, timeoutMs: 15000 });
    if (r.status === 404) break;
    if (!r.ok) throw new Error(`Jikan : HTTP ${r.status}`);
    const j = JSON.parse(r.text) as { data?: { mal_id: number; filler?: boolean; recap?: boolean }[]; pagination?: { has_next_page?: boolean } };
    for (const e of j.data ?? []) if (e.filler || e.recap) out[e.mal_id] = e.filler ? 'filler' : 'recap';
    if (!j.pagination?.has_next_page) break;
    // Trois requêtes par seconde au plus
    await new Promise((ok) => setTimeout(ok, 400));
  }
  fillers.set((all) => Object.fromEntries(Object.entries<{ at: number; e: Record<number, EpisodeKind> }>({ ...all, [malId]: { at: Date.now(), e: out } }).sort((a, b) => b[1].at - a[1].at).slice(0, 100)));
  return out;
}

/** Épisodes d'une saison à signaler (référence → hors-série ou récapitulatif) */
export async function episodeKinds(show: MediaItem, eps: MediaItem[]): Promise<Record<string, EpisodeKind>> {
  if (!cfg().animeFiller || !isAnime(show)) return {};
  const chain = await animeChain(show);
  const out: Record<string, EpisodeKind> = {};
  for (const e of eps) {
    const p = place(chain, e.seasonNumber ?? 1, e.episodeNumber ?? 0);
    if (!p?.entry.idMal) continue;
    const kind = (await loadFiller(p.entry.idMal))[p.episode];
    if (kind) out[e.id] = kind;
  }
  return out;
}

/* ------------------------------------------------- Avancement envoyé */

export const animeSyncOn = () => !!(cfg().anilistToken || cfg().malToken);

export async function animeMarkWatched(ep: MediaItem): Promise<void> {
  if (!animeSyncOn() || ep.type !== 'episode' || !ep.seriesId || !ep.episodeNumber) return;
  const show = await getItem(ep.seriesId);
  if (!show || !isAnime(show)) return;
  const p = place(await animeChain(show), ep.seasonNumber ?? 1, ep.episodeNumber);
  if (!p) return;
  const done = !!p.entry.episodes && p.episode >= p.entry.episodes;
  await Promise.all([cfg().anilistToken ? pushAnilist(p.entry.id, p.episode, done) : null, cfg().malToken && p.entry.idMal ? pushMal(p.entry.idMal, p.episode, done) : null]);
}

async function pushAnilist(id: number, progress: number, done: boolean): Promise<void> {
  const token = cfg().anilistToken;
  const cur = (await anilist<{ Media: { mediaListEntry?: { progress?: number; status?: string } | null } }>('query($id:Int){Media(id:$id){mediaListEntry{progress status}}}', { id }, token)).Media.mediaListEntry;
  // Un épisode revu ne fait jamais reculer l'avancement
  if (cur && ((cur.progress ?? 0) >= progress || cur.status === 'COMPLETED')) return;
  await anilist('mutation($id:Int,$p:Int,$s:MediaListStatus){SaveMediaListEntry(mediaId:$id,progress:$p,status:$s){id}}', { id, p: progress, s: done ? 'COMPLETED' : 'CURRENT' }, token);
}

export async function anilistName(token: string): Promise<string> {
  return (await anilist<{ Viewer: { name: string } }>('query{Viewer{name}}', {}, token)).Viewer.name;
}

/** Jeton collé par l'utilisateur : seul, ou dans l'adresse de retour (« …#access_token=… ») */
export const readToken = (text: string): string => (text.match(/access_token=([^&\s]+)/)?.[1] ?? text).trim();
export const anilistAuthUrl = (clientId: string) => `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(clientId.trim())}&response_type=token`;

/* ---- MyAnimeList : application personnelle, code à recopier depuis l'adresse de retour */

const MAL = 'https://myanimelist.net/v1/oauth2';
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

export function malVerifier(): string {
  const a = crypto.getRandomValues(new Uint8Array(48));
  return Array.from(a, (x) => (x % 36).toString(36)).join('');
}
/** MyAnimeList n'accepte que le défi « plain » */
export const malAuthUrl = (clientId: string, verifier: string) => `${MAL}/authorize?${form({ response_type: 'code', client_id: clientId.trim(), code_challenge: verifier, code_challenge_method: 'plain' })}`;
export const readCode = (text: string): string => (text.match(/[?&]code=([^&\s]+)/)?.[1] ?? text).trim();

async function malTokens(body: Record<string, string>): Promise<void> {
  const r = await httpText(`${MAL}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, rawBody: form(body), timeoutMs: 15000 });
  if (!r.ok) throw new Error(tr("MyAnimeList a refusé la connexion"));
  const t = JSON.parse(r.text) as { access_token: string; refresh_token: string; expires_in: number };
  settingsStore.set((s) => ({ ...s, malToken: t.access_token, malRefresh: t.refresh_token, malExpires: Date.now() + t.expires_in * 1000 }));
}

export async function malCall(path: string, method: 'GET' | 'PATCH', body?: Record<string, string>): Promise<Record<string, unknown>> {
  const s = cfg();
  if (s.malExpires && Date.now() > s.malExpires - 86400_000 && s.malRefresh) await malTokens({ client_id: s.malClientId, grant_type: 'refresh_token', refresh_token: s.malRefresh });
  const r = await httpText(`https://api.myanimelist.net/v2${path}`, { method, headers: { Authorization: `Bearer ${cfg().malToken}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, rawBody: body ? form(body) : undefined, timeoutMs: 15000 });
  if (!r.ok) throw new Error(`MyAnimeList : HTTP ${r.status}`);
  return JSON.parse(r.text || '{}') as Record<string, unknown>;
}

export async function malLogin(clientId: string, code: string, verifier: string): Promise<string> {
  await malTokens({ client_id: clientId.trim(), grant_type: 'authorization_code', code: readCode(code), code_verifier: verifier });
  return String((await malCall('/users/@me', 'GET')).name ?? '');
}

async function pushMal(id: number, progress: number, done: boolean): Promise<void> {
  const cur = (await malCall(`/anime/${id}?fields=my_list_status`, 'GET')).my_list_status as { num_episodes_watched?: number; status?: string } | undefined;
  if (cur && ((cur.num_episodes_watched ?? 0) >= progress || cur.status === 'completed')) return;
  await malCall(`/anime/${id}/my_list_status`, 'PATCH', { num_watched_episodes: String(progress), status: done ? 'completed' : 'watching' });
}
