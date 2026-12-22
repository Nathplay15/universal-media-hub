import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { channelList, listLibraries, tvGuide } from '../direct/engine';
import { createStore, favoritesStore, settingsStore } from './store';
import { visibleChannels } from './liveTv';
import { addReminder } from './reminders';

/** Équipes favorites : leurs matchs sont cherchés dans le guide TV, avec un rappel avant le début */
export const teamsStore = createStore<{ names: string[]; remind: boolean; at: number }>('umh_teams', { names: [], remind: true, at: 0 });

export interface Match { team: string; channel: MediaItem; program: GuideProgram }

const plain = (s: string) => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Le nom entier de l'équipe doit apparaître dans le titre (ou le sous-titre) ; les rediffusions sont écartées */
export function teamIn(p: Pick<GuideProgram, 'title' | 'episodeTitle' | 'desc'>, teams: string[]): string | undefined {
  const head = plain(`${p.title} ${p.episodeTitle ?? ''}`);
  if (/ (rediffusion|rediff|replay|resume|highlights|magazine) /.test(head)) return undefined;
  const direct = teams.find((t) => plain(t).trim() && head.includes(plain(t)));
  if (direct) return direct;
  // Beaucoup de guides mettent « Football » en titre et l'affiche dans la première phrase
  const first = plain((p.desc ?? '').slice(0, 160));
  return / (vs|v|contre|affronte|recoit|face a|against) | - /.test(` ${(p.desc ?? '').slice(0, 160).toLowerCase()} `) ? teams.find((t) => plain(t).trim() && first.includes(plain(t))) : undefined;
}

/** Un match par horaire : la même affiche sur plusieurs chaînes ne compte qu'une fois */
export function dedupe(list: Match[]): Match[] {
  const out: Match[] = [];
  for (const m of [...list].sort((a, b) => a.program.start - b.program.start)) {
    if (!out.some((x) => x.team === m.team && Math.abs(x.program.start - m.program.start) < 30 * 60_000)) out.push(m);
  }
  return out;
}

export async function findMatches(hours = 72): Promise<Match[]> {
  const { names } = teamsStore.get();
  if (!names.length) return [];
  const now = Date.now();
  const favs = favoritesStore.get();
  const srcs = [...new Set((await listLibraries()).filter((l) => l.type === 'channel').map((l) => l.provider))];
  const all = await Promise.all(
    srcs.map(async (src) => {
      const chans = visibleChannels(await channelList(`${src}:0`).catch(() => [] as MediaItem[]), settingsStore.get().groupChannels);
      // Tes chaînes favorites d'abord : c'est sur elles que le rappel ouvrira le match
      const list = [...chans.filter((c) => favs[c.id]), ...chans.filter((c) => !favs[c.id])].slice(0, 800);
      const guide = await tvGuide(src, list.map((c) => c.id), now, now + hours * 3600_000).catch(() => ({} as Record<string, GuideProgram[]>));
      return list.flatMap((channel) => (guide[channel.id] ?? []).flatMap((program) => {
        const team = program.stop > now ? teamIn(program, names) : undefined;
        return team ? [{ team, channel, program }] : [];
      }));
    }),
  );
  return dedupe(all.flat());
}

/** Au lancement (au plus toutes les six heures) : programme les rappels des prochains matchs */
export async function remindMatches(force = false): Promise<Match[]> {
  const st = teamsStore.get();
  if (!st.names.length || (!force && (!st.remind || Date.now() - st.at < 6 * 3600_000))) return [];
  const found = await findMatches();
  teamsStore.set((s) => ({ ...s, at: Date.now() }));
  if (st.remind) for (const m of found) if (m.program.start > Date.now() + 60_000) await addReminder(m.channel.id, m.channel.title, m.program).catch(() => false);
  return found;
}
