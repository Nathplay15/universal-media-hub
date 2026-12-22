/**
 * Casques et voiture :
 * - reprise de la musique quand le casque Bluetooth (ou la voiture) se reconnecte, si elle a été coupée récemment ;
 * - égaliseur mémorisé pour chaque appareil (casque, enceinte…), et celui du téléphone quand rien n'est branché.
 */
import { Capacitor } from '@capacitor/core';
import { AudioDevices } from '../plugins';
import { setSetting, settingsStore, type Settings } from './store';
import { audioStore } from '../player/audioStore';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

type Eq = Pick<Settings, 'eqEnabled' | 'eqPreset' | 'eqGains' | 'eqPreamp'>;
const PHONE = '';
let device = PHONE;
let applying = false;
let pausedAt = 0;

const eqOf = (s: Settings): Eq => ({ eqEnabled: s.eqEnabled, eqPreset: s.eqPreset, eqGains: [...s.eqGains], eqPreamp: s.eqPreamp });
const sameEq = (a: Eq, b: Eq) => JSON.stringify(a) === JSON.stringify(b);

function applyEqFor(name: string): void {
  const s = settingsStore.get();
  if (!s.eqPerDevice) return;
  const saved = s.eqByDevice[name];
  if (!saved || sameEq(saved, eqOf(s))) return;
  applying = true;
  try {
    (Object.keys(saved) as (keyof Eq)[]).forEach((k) => setSetting(k, saved[k] as never));
  } finally {
    applying = false;
  }
  if (name) toast(tr("Égaliseur de « {0} »", [name]), 'info');
}

/** Décision de reprise (exportée pour les tests) : musique en pause depuis moins d'une heure */
export function shouldResume(now: number, lastPause: number, hasQueue: boolean, playing: boolean): boolean {
  return hasQueue && !playing && lastPause > 0 && now - lastPause < 60 * 60_000;
}

let started = false;
export function startAudioDevices(): void {
  if (started || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AudioDevices')) return;
  started = true;
  let wasPlaying = audioStore.get().playing;
  audioStore.subscribe(() => {
    const p = audioStore.get().playing;
    if (wasPlaying && !p) pausedAt = Date.now();
    if (p) pausedAt = 0;
    wasPlaying = p;
  });
  // L'égaliseur réglé pendant qu'un casque est branché est retenu pour ce casque
  let lastEq = eqOf(settingsStore.get());
  settingsStore.subscribe(() => {
    const s = settingsStore.get();
    const eq = eqOf(s);
    if (sameEq(eq, lastEq)) return;
    lastEq = eq;
    if (applying || !s.eqPerDevice) return;
    setSetting('eqByDevice', { ...s.eqByDevice, [device]: eq });
  });
  void AudioDevices.current()
    .then(({ devices }) => {
      device = devices[0]?.name ?? PHONE;
      applyEqFor(device);
    })
    .catch(() => {});
  void AudioDevices.addListener('change', ({ added, removed }) => {
    if (added?.length) {
      // Égaliseur du téléphone retenu avant de passer à celui du casque, pour le retrouver au débranchement
      const st = settingsStore.get();
      if (device === PHONE && st.eqPerDevice && !st.eqByDevice[PHONE]) setSetting('eqByDevice', { ...st.eqByDevice, [PHONE]: eqOf(st) });
      device = added[0].name;
      applyEqFor(device);
      const a = audioStore.get();
      if (settingsStore.get().resumeOnHeadset && added.some((d) => d.bluetooth) && shouldResume(Date.now(), pausedAt, !!a.queue[a.index], a.playing)) {
        audioStore.set((x) => ({ ...x, playing: true }));
        toast(tr("Reprise sur « {0} »", [added[0].name]), 'info');
      }
    } else if (removed?.length && removed.some((d) => d.name === device)) {
      device = PHONE;
      applyEqFor(PHONE);
    }
  });
}
