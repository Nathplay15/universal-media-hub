/**
 * Adresse maison / adresse extérieure d'un serveur : à la maison, l'adresse locale (plus rapide,
 * pas de détour par Internet) ; dehors, l'adresse publique. Le choix est refait quand le réseau change.
 */
import type { DirectSource } from './vault';
import { httpText } from './http';
import { normalizeBaseUrl } from './caps';

const chosen = new Map<string, { url: string; at: number }>();

export const awayUrlOf = (src: DirectSource): string | undefined => {
  const v = src.options?.awayUrl;
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

/** Le serveur répond-il à cette adresse (n'importe quelle réponse HTTP, même 401) ? */
async function reachable(url: string, timeoutMs: number): Promise<boolean> {
  try {
    const r = await httpText(url, { timeoutMs });
    return r.status > 0;
  } catch {
    return false;
  }
}

/** Ordre d'essai : l'adresse maison d'abord (courte attente), sinon l'extérieure */
export async function pickAddress(src: DirectSource, probe = reachable): Promise<DirectSource> {
  const away = awayUrlOf(src);
  if (!away || !src.baseUrl) return src;
  const prev = chosen.get(src.id);
  if (prev && Date.now() - prev.at < 10 * 60_000) return { ...src, baseUrl: prev.url };
  const home = normalizeBaseUrl(src.baseUrl);
  const awayN = normalizeBaseUrl(away);
  let url = home;
  if (!(await probe(home, 1800))) url = (await probe(awayN, 6000)) ? awayN : home;
  chosen.set(src.id, { url, at: Date.now() });
  return { ...src, baseUrl: url };
}

/** Réseau changé (Wi-Fi ↔ 4G) : choix à refaire */
export function resetAddresses(id?: string): void {
  if (id) chosen.delete(id);
  else chosen.clear();
}
export const currentAddress = (id: string) => chosen.get(id)?.url;
