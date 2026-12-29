/**
 * Enregistrer toute une série sur l'appareil : les prochains épisodes du guide sont programmés à chaque ouverture de l'app,
 * et app fermée par ShowPlanner.java, qui suit les mêmes règles.
 */
import type { MediaItem } from '@umh/types';
import { splitRef } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import type { BackgroundShow } from '../plugins';
import { guideFile, tvGuide } from '../direct/engine';
import { MARGINS, record, recorderReady, recorderStore, recordingBase } from './recorder';
import { createStore, snapshot } from './store';

export interface ShowRule {
  channel: MediaItem;
  title: string;
  /** Diffusions déjà programmées (une diffusion annulée à la main n'est pas reprogrammée) */
  seen: number[];
  /** Épisodes déjà pris : une rediffusion n'est pas enregistrée deux fois */
  had: string[];
}

export const showRulesStore = createStore<ShowRule[]>('umh_rec_shows', []);

/** « Plus belle la vie, encore plus (S2 E14) » et « Plus belle la vie, encore plus » : même programme */
export const showName = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[([].*?[)\]]/g, ' ')
    .replace(/\b(s\d+\s*)?(e|ep|episode|n)\s*[°.]?\s*\d+(\s*\/\s*\d+)?\b.*$|\bs(aison)?\s*\d+\b.*$/i, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const ruleOf = (rules: ShowRule[], channel: string, title: string): ShowRule | undefined => rules.find((r) => r.channel.id === channel && showName(r.title) === showName(title));

const episodeId = (p: GuideProgram) => (p.episodeTitle || p.desc || '').slice(0, 120);

/** Diffusions à programmer pour cette série */
export function toRecord(rule: ShowRule, programs: GuideProgram[], now: number): GuideProgram[] {
  const had = new Set(rule.had);
  const name = showName(rule.title);
  return programs
    .filter((p) => p.stop > now + 60_000 && showName(p.title) === name && !rule.seen.includes(p.start))
    .sort((a, b) => a.start - b.start)
    .filter((p) => {
      const id = episodeId(p);
      if (id && had.has(id)) return false;
      if (id) had.add(id);
      return true;
    });
}

let busy = false;
export async function planShows(): Promise<number> {
  if (busy || !recorderReady() || !showRulesStore.get().length) return 0;
  busy = true;
  let n = 0;
  try {
    await (await import('./background')).pullBackground();
    for (const rule of showRulesStore.get()) {
      const now = Date.now();
      const g = await tvGuide(splitRef(rule.channel.id).instanceId, [rule.channel.id], now, now + 7 * 86400_000).catch(() => null);
      for (const p of toRecord(rule, g?.[rule.channel.id] ?? [], now)) {
        const ok = recorderStore.get().list.some((r) => r.ref === rule.channel.id && r.from === p.start) || (await record(rule.channel, { title: p.episodeTitle ? `${p.title} · ${p.episodeTitle}` : p.title, from: p.start, to: p.stop, desc: p.desc, margins: true, quiet: true }).then(() => true, () => false));
        if (!ok) break;
        n++;
        showRulesStore.set((l) => l.map((r) => (r.channel.id === rule.channel.id && r.title === rule.title ? { ...r, seen: [...r.seen.filter((t) => t > now - 86400_000), p.start], had: [...r.had, episodeId(p)].filter(Boolean).slice(-200) } : r)));
      }
    }
  } finally {
    busy = false;
  }
  return n;
}

export async function recordShow(channel: MediaItem, title: string): Promise<number> {
  if (!ruleOf(showRulesStore.get(), channel.id, title)) showRulesStore.set((l) => [...l, { channel: snapshot(channel), title, seen: [], had: [] }]);
  return planShows();
}

/** Ce qu'il faut pour continuer app fermée */
export async function showsJob(): Promise<BackgroundShow[]> {
  const out: BackgroundShow[] = [];
  for (const r of showRulesStore.get()) {
    const g = await guideFile(r.channel.id).catch(() => null);
    const base = g && (await recordingBase(r.channel).catch(() => null));
    if (g && base) out.push({ channel: r.channel.id, title: r.title, name: showName(r.title), guide: g.url, ids: g.ids, seen: r.seen, had: r.had, record: { ...base, ...MARGINS } });
  }
  return out;
}

/** Reprend ce qui a été programmé app fermée : ni redemandé, ni enregistré deux fois */
export function learnShows(list: { channel: string; title: string; learned: { start: number; episode: string }[] }[]): void {
  if (!list.length) return;
  showRulesStore.set((l) =>
    l.map((r) => {
      const n = list.find((x) => x.channel === r.channel.id && x.title === r.title)?.learned.filter((x) => !r.seen.includes(x.start));
      return n?.length ? { ...r, seen: [...r.seen, ...n.map((x) => x.start)], had: [...r.had, ...n.map((x) => x.episode).filter((e) => e && !r.had.includes(e))].slice(-200) } : r;
    }),
  );
}

export const forgetShow = (r: ShowRule): void => showRulesStore.set((l) => l.filter((x) => x !== r));
