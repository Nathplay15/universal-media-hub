import type { ReaderInfo } from '../direct/types';
import type { Script } from './bubbles';
import { createStore, type Settings } from '../lib/store';

export type ReadMode = Settings['readerMode'];
/** Choix gardés pour chaque série : un manga reste un manga, une BD reste une BD */
interface SeriesPrefs { mode?: ReadMode; /** Pages associées à partir de la première (décalage d'une page) */ shift?: boolean; /** EPUB : forcé en images ou en texte */ as?: 'images' | 'text'; /** Bulles traduites, depuis cette écriture */ script?: Script }
export const readerPrefs = createStore<Record<string, SeriesPrefs>>('umh_reader_series', {}, false);
export const setSeriesPrefs = (key: string, p: SeriesPrefs): void => readerPrefs.set((s) => ({ ...s, [key]: { ...s[key], ...p } }));

/** Sens de lecture : choix fait pour la série, sinon ce qu'annonce le serveur, sinon le réglage général */
export function modeOf(prefs: SeriesPrefs | undefined, info: Pick<ReaderInfo, 'direction'> | null, general: ReadMode): ReadMode {
  return prefs?.mode ?? (general === 'vertical' ? 'vertical' : info?.direction ?? general);
}

/**
 * EPUB : roman, ou manga dont chaque page n'est qu'une image ? On regarde quelques pages.
 * Les feuilles de style et scripts que le serveur glisse dans chaque page ne comptent pas comme du texte.
 */
export function epubIsText(pages: string[]): boolean {
  let text = 0;
  let images = 0;
  for (const html of pages) {
    const seen = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|title|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
    if (seen.length > 200) text++;
    else if (/<(img|image)\b/i.test(html)) images++;
  }
  // Un manga a souvent une page de crédits en texte ; un roman, une couverture en image
  return text > images;
}
