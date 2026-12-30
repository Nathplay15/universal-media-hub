import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { plainWords, scanGuide } from './guideScan';
import { createStore } from './store';
import { addReminder } from './reminders';

/** Équipes favorites : leurs matchs sont cherchés dans le guide TV, avec un rappel avant le début */
export const teamsStore = createStore<{ names: string[]; remind: boolean; at: number }>('umh_teams', { names: [], remind: true, at: 0 });

export interface Match { team: string; channel: MediaItem; program: GuideProgram }


/** Le nom entier de l'équipe doit apparaître dans le titre (ou le sous-titre) ; les rediffusions sont écartées */
export function teamIn(p: Pick<GuideProgram, 'title' | 'episodeTitle' | 'desc'>, teams: string[]): string | undefined {
  const head = plainWords(`${p.title} ${p.episodeTitle ?? ''}`);
  if (/ (rediffusion|rediff|replay|resume|highlights|magazine) /.test(head)) return undefined;
  const direct = teams.find((t) => plainWords(t).trim() && head.includes(plainWords(t)));
  if (direct) return direct;
  // Beaucoup de guides mettent « Football » en titre et l'affiche dans la première phrase
  const first = plainWords((p.desc ?? '').slice(0, 160));
  return / (vs|v|contre|affronte|recoit|face a|against) | - /.test(` ${(p.desc ?? '').slice(0, 160).toLowerCase()} `) ? teams.find((t) => plainWords(t).trim() && first.includes(plainWords(t))) : undefined;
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
  // Les chaînes favorites passent d'abord : c'est sur elles que le rappel ouvrira le match
  return dedupe(await scanGuide(now, now + hours * 3600_000, (channel, program) => {
    const team = program.stop > now ? teamIn(program, names) : undefined;
    return team ? { team, channel, program } : undefined;
  }));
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
