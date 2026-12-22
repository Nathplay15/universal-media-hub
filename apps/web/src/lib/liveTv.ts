import type { MediaItem } from '@umh/types';
import { createStore } from './store';

/* Chaînes de télévision : versions d'une même chaîne, chaînes masquées, chaîne précédente, numéros. */

export interface LiveState {
  /** Chaînes masquées (référence → nom) */
  hidden: Record<string, string>;
  /** Version choisie pour une chaîne (nom sans qualité → référence) */
  pick: Record<string, string>;
}
export const liveStore = createStore<LiveState>('umh_live', { hidden: {}, pick: {} });

const TAGS: [RegExp, number][] = [
  [/\b(8k)\b/i, 5],
  [/\b(4k|uhd|2160p?)\b/i, 4],
  [/\b(fhd|full ?hd|1080[pi]?)\b/i, 3],
  [/\b(hd|720p?)\b/i, 2],
  [/\b(sd|480p?|576[pi]?|lq|low)\b/i, 1],
];
const NOISE = /\b(8k|4k|uhd|2160p?|fhd|full ?hd|1080[pi]?|hd|720p?|sd|480p?|576[pi]?|lq|hevc|h\.?26[45]|x26[45]|raw|backup|secours|[45]0 ?fps|60 ?fps|vip|alt(?:ernate)?)\b/gi;
/** Lettres et chiffres en exposant ajoutés par certains fournisseurs (ᴴᴰ, ᶠᴴᴰ, ⁴ᴷ) */
const SUPER: Record<string, string> = { 'ᴴ': 'H', 'ᴰ': 'D', 'ᶠ': 'F', 'ᵁ': 'U', 'ᴷ': 'K', 'ˢ': 'S', '⁴': '4', '⁸': '8', 'ᴿ': 'R', 'ᴬ': 'A', 'ᵂ': 'W', 'ᵛ': 'V', 'ᶦ': 'I', 'ᵖ': 'P' };
const flat = (s: string) => s.replace(/[ᴴᴰᶠᵁᴷˢ⁴⁸ᴿᴬᵂᵛᶦᵖ]+/g, (m) => ` ${[...m].map((c) => SUPER[c] ?? c).join('')} `);

/** 0 = inconnue, 1 = SD, 2 = HD, 3 = Full HD, 4 = 4K, 5 = 8K */
export function channelQuality(title: string): number {
  const t = flat(title);
  return TAGS.find(([re]) => re.test(t))?.[1] ?? 0;
}
export const qualityName = (q: number): string => ['', 'SD', 'HD', 'Full HD', '4K', '8K'][q] ?? '';

/** Nom de la chaîne sans sa qualité : « FR: TF1 FHD » → « fr tf1 » */
export function channelKey(title: string): string {
  const k = flat(title).replace(NOISE, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}+&]+/gu, ' ').trim();
  return k || title.trim().toLowerCase();
}

export const versionsOf = (it: MediaItem): string[] => (it.extra?.versions as string[] | undefined) ?? [it.id];

/** Ordre de préférence : 4K d'abord sur un téléviseur, Full HD d'abord sur un écran de téléphone */
function rank(q: number, big: boolean): number {
  return (big ? [2.5, 1, 3, 4, 5, 4.5] : [2.5, 1, 3, 5, 4, 0])[q] ?? 0;
}

/** Une ligne par chaîne ; les autres versions restent dans `extra.versions` (la meilleure d'abord) */
export function groupChannels(items: MediaItem[], pick: Record<string, string> = {}, big = false): MediaItem[] {
  const by = new Map<string, MediaItem[]>();
  for (const it of items) {
    const k = `${it.provider}|${channelKey(it.title)}`;
    const l = by.get(k);
    if (l) l.push(it);
    else by.set(k, [it]);
  }
  const out: MediaItem[] = [];
  for (const [k, l] of by) {
    if (l.length === 1) {
      out.push(l[0]);
      continue;
    }
    const chosen = pick[k];
    const sorted = l.map((it, i) => ({ it, i, r: it.id === chosen ? 99 : rank(channelQuality(it.title), big) })).sort((a, b) => b.r - a.r || a.i - b.i).map((x) => x.it);
    const main = sorted[0];
    const info = sorted.find((x) => x.extra?.nowTitle);
    out.push({
      ...main,
      channelNumber: main.channelNumber ?? l.find((x) => x.channelNumber)?.channelNumber,
      poster: main.poster ?? l.find((x) => x.poster)?.poster,
      progress: main.progress ?? info?.progress,
      extra: { ...main.extra, nowTitle: main.extra?.nowTitle ?? info?.extra?.nowTitle, nextTitle: main.extra?.nextTitle ?? info?.extra?.nextTitle, versions: sorted.map((x) => x.id), versionNames: sorted.map((x) => x.title) },
    });
  }
  return out;
}

export function pickVersion(it: MediaItem, ref: string): void {
  liveStore.set((s) => ({ ...s, pick: { ...s.pick, [`${it.provider}|${channelKey(it.title)}`]: ref } }));
}

export function hideChannels(list: { id: string; title: string }[], hidden = true): void {
  liveStore.set((s) => {
    const h = { ...s.hidden };
    for (const c of list) {
      if (hidden) h[c.id] = c.title;
      else delete h[c.id];
    }
    return { ...s, hidden: h };
  });
}

/** Chaînes affichées : masquées retirées, versions regroupées */
export function visibleChannels(items: MediaItem[], group: boolean): MediaItem[] {
  const { hidden, pick } = liveStore.get();
  const shown = Object.keys(hidden).length ? items.filter((i) => !hidden[i.id]) : items;
  return group ? groupChannels(shown, pick, document.documentElement.classList.contains('tv')) : shown;
}

/* ------------------------------------------------ Chaîne précédente, essais */

/** Chaîne en cours et chaîne d'avant (mémoire seulement) */
const recent: string[] = [];
export function channelOpened(ref: string): void {
  if (recent[0] === ref) return;
  const i = recent.indexOf(ref);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(ref);
  recent.length = Math.min(recent.length, 10);
}
export const previousChannel = (current: string, versions: string[] = []): string | undefined => recent.find((r) => r !== current && !versions.includes(r));

/** Versions déjà essayées sans succès, pour ne pas tourner en rond */
const failed = new Map<string, number>();
export function nextVersion(current: string, versions: string[]): string | undefined {
  failed.set(current, Date.now());
  return versions.find((v) => v !== current && Date.now() - (failed.get(v) ?? 0) > 120_000);
}
export const versionWorks = (ref: string): void => void failed.delete(ref);

/** Chaîne correspondant au numéro tapé : numéro annoncé d'abord, sinon rang dans la liste */
export function channelByNumber(list: MediaItem[], n: number): MediaItem | undefined {
  return list.find((c) => parseInt(String(c.channelNumber ?? ''), 10) === n) ?? (list.some((c) => c.channelNumber) ? undefined : list[n - 1]);
}
