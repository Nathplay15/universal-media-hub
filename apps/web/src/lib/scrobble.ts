/**
 * Scrobbling : les morceaux écoutés sont envoyés à Last.fm et / ou ListenBrainz
 * (« en cours d'écoute » au début, puis le scrobble après la moitié du morceau ou 4 minutes).
 */
import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { md5 } from './md5';
import { setSetting, settingsStore } from './store';
import { audioStore } from '../player/audioStore';
import { tr } from '../i18n';

const LFM = 'https://ws.audioscrobbler.com/2.0/';
const LB = 'https://api.listenbrainz.org/1';

/** Règle commune Last.fm / ListenBrainz : morceau de plus de 30 s, écouté à moitié ou 4 minutes */
export function scrobbleDue(listened: number, duration: number): boolean {
  if (!duration || duration < 30) return false;
  return listened >= Math.min(duration / 2, 240);
}

export function lastfmSig(params: Record<string, string>, secret: string): string {
  const base = Object.keys(params)
    .filter((k) => k !== 'format' && k !== 'callback')
    .sort()
    .map((k) => k + params[k])
    .join('');
  return md5(base + secret);
}

async function lastfmCall(params: Record<string, string>): Promise<Record<string, unknown>> {
  const s = settingsStore.get();
  const p: Record<string, string> = { ...params, api_key: s.lastfmKey.trim() };
  p.api_sig = lastfmSig(p, s.lastfmSecret.trim());
  p.format = 'json';
  const body = new URLSearchParams(p).toString();
  const r = await httpText(LFM, { method: 'POST', rawBody: body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeoutMs: 15000 });
  const j = JSON.parse(r.text || '{}') as Record<string, unknown> & { error?: number; message?: string };
  if (j.error) throw new Error(`Last.fm : ${j.message ?? j.error}`);
  if (!r.ok) throw new Error(tr("Last.fm : erreur HTTP {0}", [r.status]));
  return j;
}

/** Connexion Last.fm (identifiant + mot de passe, jamais gardés : seule la clé de session l'est) */
export async function lastfmLogin(username: string, password: string): Promise<string> {
  const j = (await lastfmCall({ method: 'auth.getMobileSession', username, password })) as { session?: { key: string; name: string } };
  if (!j.session?.key) throw new Error(tr("Connexion Last.fm refusée"));
  setSetting('lastfmSession', j.session.key);
  setSetting('lastfmUser', j.session.name);
  return j.session.name;
}

async function listenbrainz(type: 'playing_now' | 'single', it: MediaItem, at?: number): Promise<void> {
  const token = settingsStore.get().listenbrainzToken.trim();
  const listen: Record<string, unknown> = {
    track_metadata: {
      artist_name: it.artist ?? '',
      track_name: it.title,
      ...(it.album ? { release_name: it.album } : {}),
      additional_info: { duration_ms: it.duration ? Math.round(it.duration * 1000) : undefined, media_player: 'Media Hub', submission_client: 'Media Hub' },
    },
  };
  if (at) listen.listened_at = Math.floor(at / 1000);
  const r = await httpText(`${LB}/submit-listens`, { method: 'POST', body: { listen_type: type, payload: [listen] }, headers: { Authorization: `Token ${token}` }, timeoutMs: 15000 });
  if (r.status === 401) throw new Error(tr("Jeton ListenBrainz refusé"));
}

export async function testListenbrainz(token: string): Promise<string> {
  const r = await httpText(`${LB}/validate-token`, { headers: { Authorization: `Token ${token.trim()}` }, timeoutMs: 12000 });
  const j = JSON.parse(r.text || '{}') as { valid?: boolean; user_name?: string };
  if (!j.valid) throw new Error(tr("Jeton ListenBrainz refusé"));
  return j.user_name ?? '';
}

const lfmOn = () => {
  const s = settingsStore.get();
  return !!(s.lastfmSession && s.lastfmKey && s.lastfmSecret);
};
const lbOn = () => !!settingsStore.get().listenbrainzToken.trim();

function nowPlaying(it: MediaItem): void {
  if (lfmOn())
    void lastfmCall({ method: 'track.updateNowPlaying', artist: it.artist ?? '', track: it.title, ...(it.album ? { album: it.album } : {}), ...(it.duration ? { duration: String(Math.round(it.duration)) } : {}), sk: settingsStore.get().lastfmSession }).catch(() => {});
  if (lbOn()) void listenbrainz('playing_now', it).catch(() => {});
}

function scrobble(it: MediaItem, startedAt: number): void {
  if (lfmOn())
    void lastfmCall({ method: 'track.scrobble', artist: it.artist ?? '', track: it.title, timestamp: String(Math.floor(startedAt / 1000)), ...(it.album ? { album: it.album } : {}), ...(it.duration ? { duration: String(Math.round(it.duration)) } : {}), sk: settingsStore.get().lastfmSession }).catch(() => {});
  if (lbOn()) void listenbrainz('single', it, startedAt).catch(() => {});
}

/** Musique seulement (pas les radios, podcasts ni livres audio), avec un artiste connu */
const scrobblable = (it?: MediaItem): it is MediaItem => !!it && it.type === 'track' && !!it.artist && !it.extra?.radio && !it.extra?.podcast;

let started = false;
export function startScrobbler(): void {
  if (started) return;
  started = true;
  let curKey = '';
  let listened = 0;
  let lastPos = 0;
  let startedAt = 0;
  let done = false;
  audioStore.subscribe(() => {
    const a = audioStore.get();
    const it = a.queue[a.index];
    const key = it ? `${it.id}#${a.nonce}` : '';
    if (key !== curKey) {
      curKey = key;
      listened = 0;
      lastPos = a.position;
      startedAt = Date.now();
      done = false;
      if (scrobblable(it) && a.playing && (lfmOn() || lbOn())) nowPlaying(it);
      return;
    }
    if (!scrobblable(it) || done || !(lfmOn() || lbOn())) return;
    const d = a.position - lastPos;
    lastPos = a.position;
    // Seule la lecture continue compte (un saut en avant ne vaut pas écoute)
    if (a.playing && d > 0 && d < 3) listened += d;
    if (scrobbleDue(listened, a.duration || it.duration || 0)) {
      done = true;
      scrobble(it, startedAt);
    }
  });
}
