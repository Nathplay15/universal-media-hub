import { getSources } from '../direct/engine';

/** Nom de chaque source, tel que la personne l'a choisi */
export const sourceNames = async (): Promise<Record<string, string>> => Object.fromEntries((await getSources().catch(() => [])).map((s) => [s.id, s.name]));
