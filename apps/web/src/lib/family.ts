import type { FamilyBox } from '../direct/types';
import { getSources, providerFor } from '../direct/engine';
import { createStore } from './store';
import { currentProfile, isKids, listProfiles } from './profiles';
import { grantBonus, lockReason } from './screenTime';
import { notifyUser } from './notify';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/**
 * Temps d'écran accordé à distance. L'enfant et le parent utilisent le même serveur Jellyfin (ou Emby) :
 * une petite boîte aux lettres y est rangée dans les préférences d'affichage du compte, rien d'autre à installer.
 */
interface Ask { name: string; at: number }
interface Grant { minutes: number; at: number }

const slug = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'enfant';
/** Une autorisation reste valable trois heures : au-delà, elle ne doit pas servir le lendemain */
const VALID = 3 * 3600_000;
const ASK_VALID = 2 * 3600_000;

const seen = createStore<{ grant: number; asks: Record<string, number> }>('umh_family', { grant: 0, asks: {} });

async function box(): Promise<FamilyBox | null> {
  for (const s of await getSources()) {
    if (!s.enabled || !['jellyfin', 'emby'].includes(s.type)) continue;
    const b = (await providerFor(s.id)).familyBox?.();
    if (b) return b;
  }
  return null;
}

export const canAskRemotely = async (): Promise<boolean> => !!(await box().catch(() => null));

const parse = <T,>(v?: string | null): T | null => {
  try {
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
};

/** Autorisation encore bonne et pas déjà utilisée ? */
export function usable(g: Grant | null, used: number, now = Date.now()): boolean {
  return !!g && g.minutes > 0 && g.at > used && now - g.at < VALID;
}

export async function askTime(): Promise<void> {
  const b = await box();
  if (!b) throw new Error(tr("Il faut un serveur Jellyfin ou Emby commun avec le parent"));
  const name = currentProfile().name;
  await b.write(`ask:${slug(name)}`, JSON.stringify({ name, at: Date.now() } satisfies Ask));
}

export async function giveTime(name: string, minutes: number): Promise<void> {
  const b = await box();
  if (!b) throw new Error(tr("Il faut un serveur Jellyfin ou Emby commun avec l'enfant"));
  await b.write(`grant:${slug(name)}`, JSON.stringify({ minutes, at: Date.now() } satisfies Grant));
}

/** Appareil de l'enfant : le parent a-t-il répondu ? Vrai si du temps vient d'être ajouté */
export async function collectGrant(): Promise<boolean> {
  const b = await box().catch(() => null);
  const g = parse<Grant>((await b?.read().catch(() => null))?.[`grant:${slug(currentProfile().name)}`]);
  if (!g || !usable(g, seen.get().grant)) return false;
  seen.set((s) => ({ ...s, grant: g.at }));
  grantBonus(g.minutes);
  toast(tr("Un parent t'a donné {0} minutes de plus", [g.minutes]), 'ok');
  return true;
}

/** Appareil du parent : demandes des enfants arrivées depuis la dernière fois */
async function checkAsks(): Promise<void> {
  const b = await box().catch(() => null);
  if (!b) return;
  const all = await b.read().catch(() => ({}) as Record<string, string>);
  for (const [k, v] of Object.entries(all)) {
    if (!k.startsWith('ask:')) continue;
    const a = parse<Ask>(v);
    if (!a || a.at <= (seen.get().asks[k] ?? 0) || Date.now() - a.at > ASK_VALID) continue;
    seen.set((s) => ({ ...s, asks: { ...s.asks, [k]: a.at } }));
    if (document.visibilityState === 'visible') {
      toast(tr("{0} demande du temps d'écran", [a.name]), 'info', { label: tr("Donner 30 min"), run: () => void giveTime(a.name, 30).then(() => toast(tr("30 minutes accordées à {0}", [a.name]), 'ok')).catch((e: Error) => toast(e.message, 'err')) }, 20000);
    } else await notifyUser({ title: tr("Temps d'écran"), body: tr("{0} demande du temps d'écran", [a.name]), route: '/settings/profiles', urgent: true });
  }
}

export function startFamily(): () => void {
  if (isKids) {
    // Donné d'avance ou pendant que l'écran de fin est affiché
    const id = window.setInterval(() => lockReason() && void collectGrant(), 12_000);
    return () => window.clearInterval(id);
  }
  const first = window.setTimeout(() => void checkAsks(), 9000);
  const id = window.setInterval(() => {
    const active = listProfiles().some((p) => p.kids) || Object.keys(seen.get().asks).length > 0;
    if (active && navigator.onLine) void checkAsks();
  }, 60_000);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(id);
  };
}
