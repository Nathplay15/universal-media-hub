import { httpText } from '../direct/http';
import { createStore, settingsStore } from './store';
import { tr } from '../i18n';

/**
 * YouTube, dans les règles : recherche par l'API officielle (clé Google personnelle et gratuite), nouveautés des
 * chaînes suivies par leur flux public (sans clé ni quota), lecture dans le lecteur intégré officiel.
 */
export interface YtVideo { id: string; title: string; channel: string; channelId: string; thumb: string; date: string }
export interface YtChannel { id: string; title: string; thumb?: string }

export const ytChannels = createStore<YtChannel[]>('umh_yt_channels', [], false);
export const ytSearchable = () => !!settingsStore.get().youtubeKey.trim();
const thumbOf = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** Lien ou texte collé → vidéo, chaîne (identifiant ou @nom), ou rien */
export function parseYtLink(s: string): { video?: string; channel?: string; handle?: string } | null {
  const t = s.trim();
  if (/^UC[\w-]{22}$/.test(t)) return { channel: t };
  if (/^@[\w.-]{3,30}$/.test(t)) return { handle: t };
  let u: URL;
  try {
    u = new URL(/^https?:/i.test(t) ? t : `https://${t}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const ok = (v?: string | null) => (v && /^[\w-]{11}$/.test(v) ? { video: v } : null);
  if (host === 'youtu.be') return ok(u.pathname.slice(1));
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const [, a, b] = u.pathname.split('/');
  if (a === 'watch') return ok(u.searchParams.get('v'));
  if (['shorts', 'live', 'embed'].includes(a)) return ok(b);
  if (a === 'channel' && /^UC[\w-]{22}$/.test(b ?? '')) return { channel: b };
  if (a?.startsWith('@')) return { handle: decodeURIComponent(a) };
  return null;
}

/** L'API renvoie les titres encodés pour du HTML (&#39; &amp;) */
const decode = (s: string) => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent ?? s;

async function api<T>(path: string, q: Record<string, string>): Promise<T> {
  const key = settingsStore.get().youtubeKey.trim();
  const r = await httpText(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...q, key })}`, { timeoutMs: 15000 });
  if (r.ok) return JSON.parse(r.text) as T;
  if (/quotaExceeded/.test(r.text)) throw new Error(tr("YouTube : limite du jour atteinte pour ta clé, réessaie demain"));
  if (r.status === 400 || r.status === 403) throw new Error(tr("YouTube refuse cette clé : vérifie que « YouTube Data API v3 » est activée"));
  throw new Error(tr("YouTube : erreur HTTP {0}", [r.status]));
}

interface Snip { title: string; channelTitle: string; channelId: string; publishedAt: string; thumbnails?: { medium?: { url: string }; default?: { url: string } } }

export async function searchYoutube(q: string): Promise<{ videos: YtVideo[]; channels: YtChannel[] }> {
  const j = await api<{ items?: { id: { videoId?: string; channelId?: string }; snippet: Snip }[] }>('search', { part: 'snippet', type: 'video,channel', maxResults: '30', q });
  const videos: YtVideo[] = [];
  const channels: YtChannel[] = [];
  for (const { id, snippet: s } of j.items ?? []) {
    if (id.videoId) videos.push({ id: id.videoId, title: decode(s.title), channel: decode(s.channelTitle), channelId: s.channelId, thumb: s.thumbnails?.medium?.url ?? thumbOf(id.videoId), date: s.publishedAt });
    else if (id.channelId) channels.push({ id: id.channelId, title: decode(s.title), thumb: s.thumbnails?.default?.url });
  }
  return { videos, channels };
}

export async function testYoutubeKey(): Promise<void> {
  await api('videos', { part: 'id', id: 'jNQXAC9IVRw' }); // 1 unité de quota, contre 100 pour une recherche
}

/** Flux public d'une chaîne : ses 15 dernières vidéos */
export function parseFeed(xml: string): { title: string; videos: YtVideo[] } {
  const d = new DOMParser().parseFromString(xml, 'text/xml');
  const text = (e: Element | Document, n: string) => e.getElementsByTagName(n)[0]?.textContent ?? '';
  const title = text(d, 'title');
  return {
    title,
    videos: Array.from(d.getElementsByTagName('entry')).map((e) => ({ id: text(e, 'yt:videoId'), title: text(e, 'title'), channel: title, channelId: text(e, 'yt:channelId'), thumb: thumbOf(text(e, 'yt:videoId')), date: text(e, 'published') })).filter((v) => v.id),
  };
}

export async function channelFeed(id: string): Promise<{ title: string; videos: YtVideo[] }> {
  const r = await httpText(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { timeoutMs: 15000 });
  if (!r.ok) throw new Error(tr("YouTube : erreur HTTP {0}", [r.status]));
  return parseFeed(r.text);
}

/** Dernières vidéos de toutes les chaînes suivies ; échoue seulement si aucune ne répond */
export async function latestVideos(channels: YtChannel[]): Promise<YtVideo[]> {
  const all: YtVideo[] = [];
  let err: Error | null = null;
  let ok = 0;
  for (let i = 0; i < channels.length; i += 6) {
    await Promise.all(channels.slice(i, i + 6).map((c) => channelFeed(c.id).then((f) => { ok++; all.push(...f.videos); }).catch((e: Error) => (err = e))));
  }
  if (!ok && err) throw err;
  return all.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80);
}

export async function resolveChannel(l: { channel?: string; handle?: string }): Promise<YtChannel> {
  if (l.channel) return { id: l.channel, title: (await channelFeed(l.channel)).title };
  if (!ytSearchable()) throw new Error(tr("Pour un lien en @nom, ajoute d'abord ta clé YouTube (Réglages → Services)"));
  const c = (await api<{ items?: { id: string; snippet: Snip }[] }>('channels', { part: 'snippet', forHandle: l.handle ?? '' })).items?.[0];
  if (!c) throw new Error(tr("Chaîne introuvable"));
  return { id: c.id, title: decode(c.snippet.title), thumb: c.snippet.thumbnails?.default?.url };
}

export function toggleChannel(c: YtChannel): boolean {
  const on = !ytChannels.get().some((x) => x.id === c.id);
  ytChannels.set((l) => (on ? [...l, c] : l.filter((x) => x.id !== c.id)));
  return on;
}
