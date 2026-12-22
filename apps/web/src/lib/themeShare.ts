import { setSetting, settingsStore, type Settings } from './store';

/** Apparence à partager : un code court, collable dans l'app d'un autre */
const KEYS = ['theme', 'accent', 'cardSize', 'glass', 'homeHero', 'posterColors'] as const;
type Look = Pick<Settings, (typeof KEYS)[number]>;
const PREFIX = 'MH1.';

const OK: { [K in keyof Look]: (v: unknown) => boolean } = {
  theme: (v) => ['dark', 'oled', 'light', 'auto'].includes(v as string),
  accent: (v) => /^#[0-9a-f]{6}$/i.test(String(v)),
  cardSize: (v) => ['sm', 'md', 'lg'].includes(v as string),
  glass: (v) => ['auto', 'on', 'off'].includes(v as string),
  homeHero: (v) => typeof v === 'boolean',
  posterColors: (v) => typeof v === 'boolean',
};

export function themeCode(s: Settings = settingsStore.get()): string {
  return PREFIX + btoa(JSON.stringify(KEYS.map((k) => s[k]))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Lit un code trouvé n'importe où dans un texte ; null s'il n'est pas valable */
export function readTheme(text: string): Partial<Look> | null {
  const m = /MH1\.([\w-]+)/.exec(text);
  if (!m) return null;
  try {
    const list = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))) as unknown[];
    const out: Record<string, unknown> = {};
    KEYS.forEach((k, i) => {
      if (OK[k](list[i])) out[k] = list[i];
    });
    return Object.keys(out).length ? (out as Partial<Look>) : null;
  } catch {
    return null;
  }
}

export function applyThemeCode(text: string): boolean {
  const look = readTheme(text);
  if (!look) return false;
  setSetting('accentFromWallpaper', false);
  for (const [k, v] of Object.entries(look)) setSetting(k as keyof Settings, v as never);
  return true;
}
