import { Capacitor } from '@capacitor/core';
import { setSetting, settingsStore, type Settings } from './store';
import { HomeWidget } from '../plugins';
import { tr } from '../i18n';

function hexToRgb(hex: string): string {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '124 92 255';
  return `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}`;
}

/** Tablette ou téléphone modeste : le flou d'arrière-plan y coûte plus cher que tout le reste de l'interface */
export function modestDevice(): boolean {
  if (Capacitor.getPlatform() !== 'android') return false;
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return mem <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
}

let mq: MediaQueryList | null = null;

export function applyTheme(s: Settings = settingsStore.get()): void {
  const root = document.documentElement;
  let theme = s.theme;
  if (theme === 'auto') {
    mq = mq ?? window.matchMedia('(prefers-color-scheme: light)');
    theme = mq.matches ? 'light' : 'dark';
  }
  root.dataset.theme = theme;
  root.dataset.cards = s.cardSize;
  root.style.setProperty('--accent', s.accent);
  root.style.setProperty('--accent-rgb', hexToRgb(s.accent));
  root.classList.toggle('reduce-motion', s.reduceMotion);
  // Accessibilité : toute l'interface est en rem, la taille de base suffit
  root.style.fontSize = s.textSize === 'xlarge' ? '19px' : s.textSize === 'large' ? '17px' : '';
  root.classList.toggle('high-contrast', s.highContrast);
  root.classList.toggle('lite', s.glass === 'off' || (s.glass === 'auto' && modestDevice()));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f4f8' : theme === 'oled' ? '#000000' : '#0a0a11');
}

/** Couleur du fond d'écran (Material You), ou null si l'appareil ne la donne pas */
export async function wallpaperAccent(): Promise<string | null> {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('HomeWidget')) return null;
  try {
    return (await HomeWidget.systemAccent()).color ?? null;
  } catch {
    return null;
  }
}

async function syncWallpaperAccent(): Promise<void> {
  if (!settingsStore.get().accentFromWallpaper) return;
  const c = await wallpaperAccent();
  if (c && c !== settingsStore.get().accent) setSetting('accent', c);
}

export function initTheme(): void {
  applyTheme();
  void syncWallpaperAccent();
  // Fond d'écran changé pendant que l'app était en arrière-plan
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void syncWallpaperAccent());
  settingsStore.subscribe(() => applyTheme());
  window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => applyTheme());
}

export function haptic(ms = 8): void {
  if (!settingsStore.get().haptics) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* non supporté */
  }
}
