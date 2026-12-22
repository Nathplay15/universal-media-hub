import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { MediaItem } from '@umh/types';
import { editablePlaylists, getChildren, getItem, getSources, getStream } from '../direct/engine';
import { nativeCanPlay } from '../player/nativeVideo';
import { Alarm, type AlarmTrack, type NativeAlarm } from '../plugins';
import { createStore } from './store';
import { locale, tr } from '../i18n';

/** Réveil : ce qu'Android garde, plus de quoi l'afficher et rafraîchir ses titres */
export interface WakeAlarm extends NativeAlarm { ref: string; poster?: string; checkedAt?: number }

export const alarmsAvailable = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Alarm');
export const alarmStore = createStore<{ list: WakeAlarm[]; exact: boolean }>('', { list: [], exact: true }, false);

const take = (r: { list: NativeAlarm[]; exact: boolean }) => alarmStore.set({ list: r.list as WakeAlarm[], exact: r.exact });
/** Android a la main : un réveil unique s'éteint tout seul après avoir sonné */
export async function loadAlarms(): Promise<void> {
  if (alarmsAvailable()) take(await Alarm.state());
}

/** Prochaine sonnerie (même calcul que côté Android) */
export function nextRing(a: Pick<NativeAlarm, 'hour' | 'minute' | 'days'>, now = new Date()): Date {
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, a.hour, a.minute);
    if (d > now && (!a.days.length || a.days.includes(d.getDay()))) return d;
  }
  return now;
}

/** « lun. mar. », « Tous les jours », « En semaine », « Une fois » */
export function daysText(days: number[]): string {
  if (!days.length) return tr("Une seule fois");
  if (days.length === 7) return tr("Tous les jours");
  const s = [...days].sort().join('');
  if (s === '12345') return tr("En semaine");
  if (s === '06') return tr("Le week-end");
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map(dayName).join(' ');
}
export const dayName = (d: number): string => new Date(2024, 0, 7 + d).toLocaleDateString(locale, { weekday: 'short' });

/** Adresses à jouer : celles de la radio, ou une vingtaine de titres de la playlist */
export async function alarmTracks(it: MediaItem): Promise<AlarmTrack[]> {
  const one = async (ref: string): Promise<AlarmTrack[]> => {
    const s = await getStream(ref, { native: true });
    return [s.url, ...((s.extra?.alts as string[] | undefined) ?? [])]
      // Adresse servie par l'app elle-même : muette quand l'app est fermée
      .filter((u): u is string => nativeCanPlay(u) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u!))
      .map((url) => ({ url, hls: s.kind === 'hls' || /\.m3u8/i.test(url), headers: s.extra?.headers as Record<string, string> | undefined }));
  };
  if (it.extra?.radio || it.type === 'track') return one(it.id);
  const songs = (await getChildren(it.id)).filter((x) => x.type === 'track').sort(() => Math.random() - 0.5).slice(0, 20);
  const got = await Promise.all(songs.map((x) => one(x.id).then((l) => l.slice(0, 1), () => [])));
  return got.flat();
}

/** Playlists musicales de toutes les sources */
export async function musicPlaylists(): Promise<MediaItem[]> {
  const l = await Promise.all((await getSources()).filter((s) => s.enabled).map((s) => editablePlaylists(s.id).then((p) => p.filter((x) => x.kind !== 'video').map((x): MediaItem => ({ id: x.id, provider: s.id, type: 'playlist', title: x.title })), () => [])));
  return l.flat();
}

export async function saveAlarms(list: WakeAlarm[]): Promise<void> {
  if (list.some((a) => a.on)) await LocalNotifications.requestPermissions().catch(() => {});
  take(await Alarm.save({ list }));
}

export async function putAlarm(a: Omit<WakeAlarm, 'tracks' | 'radio' | 'channel' | 'stop' | 'snooze' | 'title'>, sound: MediaItem): Promise<void> {
  const tracks = await alarmTracks(sound);
  if (!tracks.length) throw new Error(tr("Ce choix n'a aucun titre que le réveil peut lire"));
  const full: WakeAlarm = { ...a, tracks, radio: !!sound.extra?.radio, title: sound.title, poster: sound.poster, ref: sound.id, checkedAt: Date.now(), channel: tr("Réveil"), stop: tr("Arrêter"), snooze: tr("Encore 10 min") };
  await saveAlarms([...alarmStore.get().list.filter((x) => x.id !== a.id), full].sort((x, y) => x.hour * 60 + x.minute - y.hour * 60 - y.minute));
}

/** Au lancement : adresses des réveils actifs remises à jour (une fois par jour), les liens d'un serveur peuvent changer */
export async function refreshAlarms(): Promise<void> {
  if (!alarmsAvailable()) return;
  await loadAlarms();
  let changed = false;
  const list = await Promise.all(alarmStore.get().list.map(async (a) => {
    if (!a.on || Date.now() - (a.checkedAt ?? 0) < 20 * 3600_000) return a;
    const it = await getItem(a.ref).catch(() => null);
    const tracks = it ? await alarmTracks(it).catch(() => []) : [];
    if (!tracks.length) return a;
    changed = true;
    return { ...a, tracks, checkedAt: Date.now() };
  }));
  if (changed) take(await Alarm.save({ list }));
}
