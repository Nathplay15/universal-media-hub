import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { Alarm, Ear, Recorder, type NativeRecording } from '../plugins';
import { splitRef } from '@umh/types';
import { getSources, getStream } from '../direct/engine';
import { breaksStore, findBreaks } from './ads';
import { downloadsStore } from './downloads';
import { currentProfileId, isKids } from './profiles';
import { createStore, settingsStore, snapshot } from './store';
import { toast } from '../ui/toast';
import { tr, locale } from '../i18n';

/**
 * Enregistrement d'une chaîne sur l'appareil, sans serveur : le flux est copié tel quel par un service Android,
 * tout de suite ou à l'heure du programme. Terminé, il rejoint les téléchargements.
 */
export const recorderStore = createStore<{ list: NativeRecording[]; exact: boolean }>('', { list: [], exact: true }, false);
export const recorderReady = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Recorder') && !isKids;

/** Marges : les chaînes ne commencent et ne finissent jamais à l'heure pile */
const BEFORE = 2 * 60_000;
const AFTER = 5 * 60_000;

/** Chaîne d'une liste M3U ou d'un abonnement Xtream : les serveurs (Jellyfin, Plex) enregistrent eux-mêmes */
export async function recordsHere(ref: string): Promise<boolean> {
  if (!recorderReady()) return false;
  const id = splitRef(ref).instanceId;
  return (await getSources().catch(() => [])).some((s) => s.id === id && s.type === 'iptv');
}

export const recordingOf = (list: NativeRecording[], channel: string, start?: number): NativeRecording | undefined =>
  list.find((r) => r.ref === channel && (r.state === 'planned' || r.state === 'running') && (start === undefined ? r.state === 'running' : r.from === start));

/** Enregistrement terminé → titre des téléchargements */
export function recordingItem(r: NativeRecording): MediaItem {
  const day = new Date(r.start).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  return {
    id: `rec:${r.id}`,
    provider: 'rec',
    type: 'video',
    title: r.title,
    overview: r.desc,
    thumb: r.image,
    artist: `${r.channel} · ${day}`,
    duration: Math.max(1, Math.round(((r.ended ?? r.stop) - Math.max(r.start, r.asked)) / 1000)),
  };
}

export async function refreshRecordings(): Promise<void> {
  if (!recorderReady()) return;
  const s = await Recorder.list();
  const done = s.list.filter((r) => r.state === 'done' && r.profile === currentProfileId);
  if (done.length) {
    downloadsStore.set((cur) => ({
      ...cur,
      ...Object.fromEntries(done.map((r) => [`rec:${r.id}`, { ref: `rec:${r.id}`, item: recordingItem(r), dmId: -1, path: r.path, state: 'done' as const, bytes: r.bytes, total: r.bytes, addedAt: new Date(r.ended ?? r.stop).toISOString(), by: isKids ? currentProfileId : undefined }])),
    }));
    for (const r of done) {
      await Recorder.forget({ id: r.id });
      void scanBreaks().catch(() => {});
      if (r.error === 'space') toast(tr("« {0} » : enregistrement arrêté, plus assez de place sur l'appareil", [r.title]), 'err', undefined, 7000);
    }
  }
  recorderStore.set({ exact: s.exact, list: s.list.filter((r) => r.profile === currentProfileId && r.state !== 'done') });
}

/** Ce qui ne dépend pas de l'émission : la chaîne, son adresse, où enregistrer */
export async function recordingBase(ch: MediaItem) {
  const st = await getStream(ch.id, { native: true });
  if (!st.url || !/^https?:/i.test(st.url)) throw new Error(tr("Cette chaîne ne peut pas être enregistrée"));
  return {
    ref: ch.id,
    profile: currentProfileId,
    channel: ch.title,
    image: snapshot(ch).thumb ?? snapshot(ch).poster,
    url: st.url,
    hls: st.kind === 'hls' || /\.m3u8(\?|$)/i.test(st.url),
    headers: (st.extra?.headers as Record<string, string> | undefined) ?? {},
    volume: settingsStore.get().downloadVolume,
    notice: tr("Enregistrement de {0}", [ch.title]),
    stopLabel: tr("Arrêter"),
  };
}
export const MARGINS = { before: BEFORE, after: AFTER };

export async function record(ch: MediaItem, o: { title: string; from: number; to: number; desc?: string; margins?: boolean; /** Sans message (programmation automatique) */ quiet?: boolean }): Promise<void> {
  const base = await recordingBase(ch);
  const now = Date.now();
  await Recorder.add({
    ...base,
    id: Math.floor(Math.random() * 2_000_000_000) + 1,
    title: o.title,
    desc: o.desc?.slice(0, 600),
    from: o.from,
    asked: now,
    start: o.from - (o.margins ? BEFORE : 0),
    stop: o.to + (o.margins ? AFTER : 0),
  });
  await refreshRecordings();
  if (o.quiet) return;
  if (o.from > now && !recorderStore.get().exact) toast(tr("Autorise les alarmes pour que l'enregistrement parte à l'heure"), 'info', { label: tr("Autoriser"), run: () => void Alarm.allow() }, 9000);
  else toast(o.from > now ? tr("Enregistrement programmé") : tr("Enregistrement en cours : tu le retrouveras dans Téléchargements"), 'ok');
}

let scanning = false;
/** Cherche les coupures pub des enregistrements qui n'ont pas encore été écoutés, un par un */
export async function scanBreaks(): Promise<void> {
  if (scanning || settingsStore.get().skipAds === 'off' || !Capacitor.isPluginAvailable('Ear')) return;
  scanning = true;
  try {
    for (const d of Object.values(downloadsStore.get())) {
      if (!d.ref.startsWith('rec:') || d.state !== 'done' || breaksStore.get()[d.ref]) continue;
      const found = await Ear.levels({ url: `file://${encodeURI(d.path)}`, kind: d.path.endsWith('.m3u8') ? 'hls' : 'direct' })
        .then((r) => findBreaks(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)), r.step))
        .catch(() => []);
      const all = downloadsStore.get();
      breaksStore.set((cur) => ({ ...Object.fromEntries(Object.entries(cur).filter(([k]) => all[k])), [d.ref]: found }));
    }
  } finally {
    scanning = false;
  }
}

/** Arrête (le début est gardé), annule ou retire de la liste */
export async function dropRecording(r: NativeRecording): Promise<void> {
  if (r.state === 'running') {
    await Recorder.finish({ id: r.id });
    // Le fichier se ferme en un instant
    await new Promise((ok) => setTimeout(ok, 1200));
  } else await Recorder.forget({ id: r.id, file: true });
  await refreshRecordings();
}

export const recordingError = (e?: string): string =>
  e === 'format' ? tr("Format de chaîne non pris en charge")
    : e === 'space' ? tr("Plus assez de place sur l'appareil")
    : e === 'blocked' ? tr("Android a bloqué le départ : autorise les alarmes")
    : e === 'missed' ? tr("L'appareil était éteint")
    : tr("La chaîne n'a pas répondu");

/** Programmés, en cours ou manqués : au lancement et au retour dans l'app */
export function startRecorder(): () => void {
  if (!recorderReady()) return () => {};
  let planned = 0;
  const go = () => {
    if (document.hidden) return;
    void refreshRecordings()
      .catch(() => {})
      .then(async () => {
        if (Date.now() - planned < 3600_000) return;
        planned = Date.now();
        // Laisse d'abord l'app s'ouvrir
        await new Promise((ok) => setTimeout(ok, 15_000));
        await (await import('./showRecorder')).planShows();
        await (await import('./keywords')).planWords();
        await scanBreaks();
      })
      .catch(() => {});
  };
  go();
  document.addEventListener('visibilitychange', go);
  return () => document.removeEventListener('visibilitychange', go);
}
