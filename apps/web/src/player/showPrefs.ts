import type { AudioTrack, MediaItem } from '@umh/types';
import { createStore } from '../lib/store';
import type { Picture } from '../plugins';

/**
 * Préférences mémorisées par série : langue audio, sous-titres et saut automatique de l'intro / du générique.
 * Elles s'appliquent à tous les épisodes de la série, et l'emportent sur les réglages généraux.
 */
export interface ShowPrefs {
  /** Langue (code court) et intitulé de la piste audio choisie */
  audioLang?: string;
  audioLabel?: string;
  /** Sous-titres : 'off' = désactivés, sinon la langue choisie (et `subForced` si c'était une piste « forcés ») */
  subLang?: string;
  subForced?: boolean;
  /** Intro et résumé : passés automatiquement, bouton, ou rien (non défini = réglage général) */
  skipIntro?: 'auto' | 'button' | 'off';
  /** Générique de fin : épisode suivant dès qu'il commence */
  skipCredits?: boolean;
}

export const showPrefsStore = createStore<Record<string, ShowPrefs>>('umh_show_prefs', {});

/** Clé de la série d'un épisode (référence complète de la série, sinon son titre) */
export function showKey(item: Pick<MediaItem, 'type' | 'seriesId' | 'seriesTitle'>): string | null {
  if (item.type !== 'episode') return null;
  return item.seriesId ?? (item.seriesTitle ? `title:${item.seriesTitle.toLowerCase()}` : null);
}

export function showPrefsFor(item: Pick<MediaItem, 'type' | 'seriesId' | 'seriesTitle'>): ShowPrefs {
  const k = showKey(item);
  return (k && showPrefsStore.get()[k]) || {};
}

export function setShowPrefs(item: Pick<MediaItem, 'type' | 'seriesId' | 'seriesTitle'>, patch: Partial<ShowPrefs>): void {
  const k = showKey(item);
  if (!k) return;
  showPrefsStore.set((all) => {
    const next = { ...(all[k] ?? {}), ...patch };
    for (const key of Object.keys(next) as (keyof ShowPrefs)[]) if (next[key] === undefined) delete next[key];
    return { ...all, [k]: next };
  });
}

/** Réglage de l'image, gardé par série (ou par film) */
export const pictureStore = createStore<Record<string, Picture>>('umh_picture', {});
export const pictureKey = (item: Pick<MediaItem, 'id' | 'type' | 'seriesId' | 'seriesTitle'>): string => showKey(item) ?? item.id;
export const isPlain = (p?: Picture): boolean => !p || (!p.brightness && !p.contrast && !p.saturation);
export function setPicture(key: string, p: Picture): void {
  pictureStore.set((all) => {
    const { [key]: _, ...rest } = all;
    return Object.fromEntries([...Object.entries(rest), ...(isPlain(p) ? [] : [[key, p] as const])].slice(-300));
  });
}

/** Code de langue court et comparable (« fre », « fra », « fr-FR » → « fr ») */
export function langCode(l?: string): string {
  if (!l) return '';
  const x = l.toLowerCase().split(/[-_]/)[0];
  const map: Record<string, string> = { fre: 'fr', fra: 'fr', eng: 'en', spa: 'es', por: 'pt', ger: 'de', deu: 'de', ita: 'it', jpn: 'ja', chi: 'zh', zho: 'zh', kor: 'ko', rus: 'ru', dut: 'nl', nld: 'nl', ara: 'ar', pol: 'pl', swe: 'sv', tur: 'tr' };
  return map[x] ?? x;
}

const AD_RE = /audio ?desc|audiodesc|\bAD\b|descriptive|visually impaired|malvoyant|description/i;

/** Piste d'audiodescription ? */
export function isAudioDescription(t: Pick<AudioTrack, 'label'>): boolean {
  return AD_RE.test(t.label);
}

/**
 * Rang de la piste audio à utiliser : préférence de la série, puis audiodescription si demandée,
 * sinon la piste par défaut du fichier. Renvoie -1 si rien ne change par rapport à la piste par défaut.
 */
export function pickAudio(tracks: Pick<AudioTrack, 'label' | 'language' | 'default'>[], prefs: ShowPrefs, preferAd: boolean): number {
  if (tracks.length < 2) return -1;
  const def = Math.max(0, tracks.findIndex((t) => t.default));
  const lang = langCode(prefs.audioLang) || langCode(tracks[def]?.language);
  const cands = tracks.map((t, i) => ({ t, i })).filter(({ t }) => !lang || !t.language || langCode(t.language) === lang);
  let pick = -1;
  if (prefs.audioLabel) pick = cands.find(({ t }) => t.label === prefs.audioLabel)?.i ?? -1;
  if (pick < 0 && preferAd) pick = cands.find(({ t }) => isAudioDescription(t))?.i ?? -1;
  if (pick < 0 && prefs.audioLang) {
    // Même langue : la piste par défaut si elle convient, sinon la première qui n'est pas une audiodescription
    const ok = cands.filter(({ t }) => !isAudioDescription(t));
    pick = (ok.find(({ i }) => i === def) ?? ok[0])?.i ?? -1;
  }
  return pick === def ? -1 : pick;
}

/**
 * Sous-titres à afficher selon la préférence de la série : rang dans `subs`, -1 = désactivés,
 * `undefined` = pas de préférence (on garde le choix automatique).
 */
export function pickSub(subs: { label: string; language?: string }[], prefs: ShowPrefs): number | undefined {
  if (!prefs.subLang) return undefined;
  if (prefs.subLang === 'off') return -1;
  const want = langCode(prefs.subLang);
  const same = subs.map((s, i) => ({ s, i })).filter(({ s }) => langCode(s.language) === want || (!s.language && langCode(s.label) === want));
  if (!same.length) return undefined;
  const forced = (s: { label: string }) => /forc/i.test(s.label);
  return (same.find(({ s }) => forced(s) === !!prefs.subForced) ?? same[0]).i;
}
