/** Enregistrer toute une série sur l'appareil : à chaque ouverture de l'app, les prochains épisodes du guide sont programmés */
import type { MediaItem } from '@umh/types';
import { splitRef } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { tvGuide } from '../direct/engine';
import { record, recorderReady, recorderStore } from './recorder';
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

export const forgetShow = (r: ShowRule): void => showRulesStore.set((l) => l.filter((x) => x !== r));
