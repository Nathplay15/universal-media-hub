import { settingsStore, type Settings } from './store';
import { tr } from '../i18n';

function hexToRgb(hex: string): string {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return '124 92 255';
  return `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}`;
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
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f4f8' : theme === 'oled' ? '#000000' : '#0a0a11');
}

export function initTheme(): void {
  applyTheme();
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
