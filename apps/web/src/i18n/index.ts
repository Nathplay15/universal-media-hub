import { pkey } from '../lib/profiles';

/** Langues disponibles. Le français est la langue source : les textes du code servent de clés. */
export type Lang = 'fr' | 'en' | 'es' | 'pt' | 'de' | 'it' | 'zh-Hans' | 'zh-Hant';
export const LANGUAGES: [string, string][] = [
  ['auto', 'Auto'],
  ['fr', 'Français'],
  ['en', 'English'],
  ['es', 'Español'],
  ['pt', 'Português'],
  ['de', 'Deutsch'],
  ['it', 'Italiano'],
  ['zh-Hans', '简体中文'],
  ['zh-Hant', '繁體中文'],
];
const LOCALES: Record<Lang, string> = { fr: 'fr-FR', en: 'en-US', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', it: 'it-IT', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };

function fromTag(tag: string): Lang {
  const t = tag.toLowerCase();
  if (t.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(t) ? 'zh-Hant' : 'zh-Hans';
  const base = t.slice(0, 2);
  return (['fr', 'en', 'es', 'pt', 'de', 'it'] as const).find((l) => l === base) ?? 'en';
}

function detect(): Lang {
  let pref = 'auto';
  try {
    pref = JSON.parse(localStorage.getItem(pkey('umh_settings')) ?? '{}').language ?? 'auto';
  } catch {
    /* ignore */
  }
  if (pref !== 'auto' && pref in LOCALES) return pref as Lang;
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] ?? navigator.language)) || 'fr';
  return fromTag(nav);
}

export const lang: Lang = detect();
/** Locale pour les dates, nombres et tris. */
export const locale = LOCALES[lang];
/** Code court (fr, en, zh…) pour les API externes (TMDB, langues des pistes) */
export const langCode = lang.slice(0, 2);

type Dict = Record<string, string>;
/** Une seule langue chargée (plus l'anglais en secours) : le démarrage n'embarque pas les 7 traductions */
const LOADERS: Record<Exclude<Lang, 'fr'>, () => Promise<Dict>> = {
  en: () => import('./en').then((m) => m.en),
  es: () => import('./es').then((m) => m.default),
  pt: () => import('./pt').then((m) => m.default),
  de: () => import('./de').then((m) => m.default),
  it: () => import('./it').then((m) => m.default),
  'zh-Hans': () => import('./zh-Hans').then((m) => m.default),
  'zh-Hant': () => import('./zh-Hant').then((m) => m.default),
};
let dict: Dict | null = null;
// Texte manquant dans une langue : l'anglais, puis le français d'origine
let fallback: Dict | null = null;

/** À attendre avant de charger l'app (main.tsx) */
export async function loadLanguage(): Promise<void> {
  if (lang === 'fr') return;
  try {
    const [d, en] = await Promise.all([LOADERS[lang](), lang === 'en' ? null : LOADERS.en()]);
    dict = d;
    fallback = en ?? d;
  } catch {
    /* fichier de langue introuvable (mise à jour partielle) : textes français */
  }
}

/** Traduit un texte français. Les {0}, {1}… sont remplacés par les arguments. */
export function tr(text: string, args?: unknown[]): string {
  let s = dict?.[text] ?? fallback?.[text] ?? text;
  if (args) s = s.replace(/\{(\d+)\}/g, (_, i) => String(args[+i] ?? ''));
  return s;
}
