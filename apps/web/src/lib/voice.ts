/** Exécute une commande dite à la voix (voir voiceCmd) */
import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { foldText, getChildren, search } from '../direct/engine';
import { audioCmd, audioStore, playQueue, skip } from '../player/audioStore';
import { Voice } from '../plugins';
import { toast } from '../ui/toast';
import { tr } from '../i18n';
import { isAudio, openItem, playItem } from './actions';
import { showEpisodes } from './watchSync';
import { navigate, routes } from './router';
import { isKids } from './profiles';
import { videoNow } from './nowPlaying';
import { parseVoice, type VoiceCmd } from './voiceCmd';

export const voiceReady = async (): Promise<boolean> => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Voice') && (await Voice.available().catch(() => ({ available: false }))).available;

const RANK: Partial<Record<MediaItem['type'], number>> = { channel: 9, movie: 8, show: 8, album: 6, artist: 6, playlist: 6, podcast: 6, book: 5, track: 5, episode: 3 };
/** Le titre qui correspond le mieux à ce qui a été dit ; rien si aucun n'est assez proche */
export function bestMatch(items: MediaItem[], what: string): MediaItem | null {
  const key = (t: string) => foldText(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const q = key(what);
  const words = q.split(' ');
  let best: MediaItem | null = null;
  let top = 0;
  for (const it of items) {
    // « Arte HD », « TF1 (1080p) » : la qualité ne fait pas partie du nom dit
    const n = it.type === 'channel' ? key(it.title.replace(/\b(FHD|UHD|HD|SD|4K|HEVC|\d{3,4}p)\b/gi, '')) : key(it.title);
    const s = (n === q ? 100 : n.startsWith(`${q} `) ? 60 : ` ${n} `.includes(` ${q} `) ? 45 : words.every((w) => n.includes(w)) ? 30 : 0);
    if (s && s + (RANK[it.type] ?? 0) > top) {
      top = s + (RANK[it.type] ?? 0);
      best = it;
    }
  }
  return best;
}

async function start(it: MediaItem): Promise<void> {
  if (it.type === 'show') {
    const eps = await showEpisodes(it);
    const real = eps.filter((e) => e.seasonNumber !== 0);
    const next = (real.length ? real : eps).find((e) => !e.watched) ?? real[0] ?? eps[0];
    return next ? playItem(next) : openItem(it);
  }
  if (it.type === 'album' || it.type === 'playlist' || it.type === 'podcast') {
    const l = (await getChildren(it.id)).filter(isAudio);
    return l.length ? playQueue(l, 0) : openItem(it);
  }
  if (it.type === 'artist') {
    const albums = await getChildren(it.id);
    const l = (await Promise.all(albums.slice(0, 6).map((a) => (isAudio(a) ? [a] : getChildren(a.id).catch(() => []))))).flat().filter(isAudio);
    return l.length ? playQueue(l.sort(() => Math.random() - 0.5), 0) : openItem(it);
  }
  return it.isFolder ? openItem(it) : playItem(it);
}

export async function runVoice(cmd: VoiceCmd): Promise<void> {
  if (cmd.do === 'search') return navigate(routes.search(cmd.what));
  if (cmd.do === 'open') return navigate(isKids && cmd.to === '/settings' ? '/' : cmd.to);
  if (cmd.do === 'play') {
    toast(tr("Je cherche « {0} »…", [cmd.what]), 'info', undefined, 1800);
    const it = bestMatch(await search(cmd.what, 40), cmd.what);
    if (!it) return navigate(routes.search(cmd.what));
    toast(it.title, 'ok', undefined, 2500);
    return start(it);
  }
  // Commandes de lecture : la vidéo ouverte, sinon la musique
  if (videoNow.get()) return void window.dispatchEvent(new CustomEvent('umh-voice', { detail: cmd }));
  const a = audioStore.get();
  if (!a.queue.length) return toast(tr("Rien n'est en cours de lecture"), 'info');
  if (cmd.do === 'seek') audioCmd({ type: 'seekBy', by: cmd.by });
  else if (cmd.do === 'jump') audioCmd({ type: 'seek', to: cmd.to });
  else if (cmd.do === 'next') skip(1);
  else if (cmd.do === 'pause' || cmd.do === 'resume') {
    if (a.playing !== (cmd.do === 'resume')) audioCmd({ type: 'toggle' });
  } else toast(tr("Cette commande marche pendant une vidéo"), 'info');
}

/** Ouvre le micro d'Android puis exécute ce qui a été dit */
export async function listenAndRun(): Promise<void> {
  if (!(await voiceReady())) return toast(tr("Cet appareil ne sait pas écouter la voix"), 'info');
  const r = await Voice.listen({ lang: navigator.language, prompt: tr("Que veux-tu faire ?") }).catch(() => ({ text: '' }));
  if (r.text) await runVoice(parseVoice(r.text)).catch((e: Error) => toast(e.message, 'err'));
}
