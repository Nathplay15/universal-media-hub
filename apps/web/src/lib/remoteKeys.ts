/** Boutons de la télécommande à programmer : un appui long ouvre une chaîne ou une page ; l'appui court ne change pas */
import { Capacitor } from '@capacitor/core';
import { Wake } from '../plugins';
import { createStore } from './store';
import { navigate, routes } from './router';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

export interface KeyAction {
  code: number;
  /** Nom du bouton donné par Android (KEYCODE_PROG_RED) */
  key: string;
  title: string;
  to: string;
}
export const remoteKeysStore = createStore<KeyAction[]>('umh_remote_keys', []);

export const remoteKeysAvailable = (): boolean => Capacitor.isNativePlatform() && document.documentElement.classList.contains('tv');

/** « KEYCODE_PROG_RED » → « Rouge » */
export function keyLabel(key: string): string {
  const k = key.replace(/^KEYCODE_/, '');
  const names: Record<string, string> = {
    PROG_RED: tr("Rouge"), PROG_GREEN: tr("Vert"), PROG_YELLOW: tr("Jaune"), PROG_BLUE: tr("Bleu"), MENU: tr("Menu"), GUIDE: tr("Guide"), INFO: tr("Infos"),
    MEDIA_PLAY_PAUSE: tr("Lecture / pause"), MEDIA_PLAY: tr("Lecture"), MEDIA_PAUSE: tr("Pause"), MEDIA_REWIND: tr("Retour rapide"), MEDIA_FAST_FORWARD: tr("Avance rapide"),
    CHANNEL_UP: tr("Chaîne suivante"), CHANNEL_DOWN: tr("Chaîne précédente"),
  };
  return names[k] ?? (/^\d$/.test(k) ? tr("Touche {0}", [k]) : k.toLowerCase().replace(/_/g, ' '));
}

const push = (learn = false) => Wake.remoteKeys({ codes: remoteKeysStore.get().map((k) => k.code), learn });

export function setKey(a: KeyAction): void {
  remoteKeysStore.set((l) => [...l.filter((k) => k.code !== a.code), a]);
  void push().catch(() => {});
}
export function dropKey(code: number): void {
  remoteKeysStore.set((l) => l.filter((k) => k.code !== code));
  void push().catch(() => {});
}

let waiting: ((k: { code: number; key: string }) => void) | null = null;
/** Le prochain bouton appuyé ; rend de quoi arrêter d'attendre */
export function learnKey(done: (k: { code: number; key: string }) => void): () => void {
  waiting = done;
  void push(true).catch(() => {});
  return () => {
    if (waiting !== done) return;
    waiting = null;
    void push().catch(() => {});
  };
}

export function startRemoteKeys(): () => void {
  // Télé pas encore reconnue au tout premier lancement : on écoute dans tous les cas
  if (!Capacitor.isNativePlatform()) return () => {};
  if (remoteKeysStore.get().length) void push().catch(() => {});
  const on = (e: Event) => {
    const k = (e as CustomEvent<{ code: number; key: string }>).detail;
    if (waiting) {
      const done = waiting;
      waiting = null;
      void push().catch(() => {});
      return done(k);
    }
    const a = remoteKeysStore.get().find((x) => x.code === k.code);
    if (!a) return;
    if (a.to === VOICE) return void import('./voice').then((x) => x.listenAndRun());
    // Même chaîne déjà à l'écran : rien à relancer
    if (location.hash === `#${a.to}`) return;
    toast(a.title, 'info', undefined, 1800);
    // Depuis le lecteur, la nouvelle chaîne remplace l'ancienne : Retour ne les remonte pas une à une
    navigate(a.to, location.hash.startsWith('#/play') && a.to.startsWith('/play'));
  };
  window.addEventListener('umh-key', on);
  return () => window.removeEventListener('umh-key', on);
}

/** Pas une page : ouvre le micro là où on est */
const VOICE = 'voice';
export const PAGES = (): { title: string; to: string }[] => [
  { title: tr("Accueil"), to: '/' },
  { title: tr("TV en direct"), to: '/live' },
  { title: tr("Films de ce soir"), to: '/tonight' },
  { title: tr("Commander à la voix"), to: VOICE },
  { title: tr("Rechercher à la voix"), to: '/search?voice=1' },
  { title: tr("Ma liste"), to: '/mylist' },
  { title: tr("Téléchargements"), to: '/downloads' },
  { title: tr("On regarde quoi ?"), to: '/choose' },
  { title: tr("Chaînes maison"), to: '/home-tv' },
];
export const channelTo = (ref: string): string => routes.play(ref);
