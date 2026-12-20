import { en } from './en';

/** Langues disponibles. Le français est la langue source : les textes du code servent de clés. */
export const LANGUAGES: [string, string][] = [['auto', 'Auto'], ['fr', 'Français'], ['en', 'English']];

function detect(): 'fr' | 'en' {
  let pref = 'auto';
  try {
    pref = JSON.parse(localStorage.getItem('umh_settings') ?? '{}').language ?? 'auto';
  } catch {
    /* ignore */
  }
  if (pref === 'fr' || pref === 'en') return pref;
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] ?? navigator.language)) || 'fr';
  return nav.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export const lang = detect();
/** Locale pour les dates, nombres et tris. */
export const locale = lang === 'fr' ? 'fr-FR' : 'en-US';
const dict: Record<string, string> | null = lang === 'en' ? en : null;

/** Traduit un texte français. Les {0}, {1}… sont remplacés par les arguments. */
export function tr(text: string, args?: unknown[]): string {
  let s = dict?.[text] ?? text;
  if (args) s = s.replace(/\{(\d+)\}/g, (_, i) => String(args[+i] ?? ''));
  return s;
}
