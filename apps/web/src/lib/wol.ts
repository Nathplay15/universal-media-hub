import { Capacitor } from '@capacitor/core';
import { Wake } from '../plugins';
import type { DirectSource } from '../direct/vault';

/** Adresse MAC normalisée (AA:BB:CC:DD:EE:FF) ou null si invalide */
export function normalizeMac(s: string): string | null {
  const hex = s.replace(/[^0-9a-f]/gi, '');
  if (hex.length !== 12) return null;
  return hex.toUpperCase().match(/../g)!.join(':');
}

export const macOf = (src: DirectSource): string | undefined => {
  const m = src.options?.mac;
  return typeof m === 'string' && normalizeMac(m) ? m : undefined;
};

export function wolAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Wake');
}

/** Diffusion du réseau de l'adresse (192.168.1.20 → 192.168.1.255), pour les box qui filtrent 255.255.255.255 */
export function broadcastFor(src: DirectSource): string | undefined {
  let host = src.host;
  if (!host && src.baseUrl) {
    try {
      host = new URL(/^https?:\/\//i.test(src.baseUrl) ? src.baseUrl : `http://${src.baseUrl}`).hostname;
    } catch {
      host = undefined;
    }
  }
  const m = host && /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(host);
  return m ? `${m[1]}.${m[2]}.${m[3]}.255` : undefined;
}

const lastWake = new Map<string, number>();

/** Réveille le serveur de cette source (au plus une fois toutes les 2 minutes) ; true si un paquet est parti */
export async function wakeSource(src: DirectSource, force = false): Promise<boolean> {
  const mac = macOf(src);
  if (!mac || !wolAvailable()) return false;
  const last = lastWake.get(src.id) ?? 0;
  if (!force && Date.now() - last < 120_000) return false;
  lastWake.set(src.id, Date.now());
  try {
    await Wake.wake({ mac, broadcast: broadcastFor(src) });
    return true;
  } catch {
    return false;
  }
}
