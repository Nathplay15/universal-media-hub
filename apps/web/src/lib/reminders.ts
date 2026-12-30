import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { GuideProgram } from '../direct/types';
import { createStore } from './store';
import { navigate, routes } from './router';
import { toast } from '../ui/toast';
import { tr, locale } from '../i18n';

/** Rappels de programmes TV : une notification 5 minutes avant le début. */
export interface Reminder {
  /** Identifiant numérique de la notification Android */
  nid: number;
  channelRef: string;
  channelName: string;
  title: string;
  start: number;
}

export const remindersStore = createStore<Record<string, Reminder>>('umh_reminders', {}, false);

const LEAD = 5 * 60_000;
const native = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');
const keyOf = (channelRef: string, p: GuideProgram) => `${channelRef}@${p.start}`;

export const hasReminder = (rem: Record<string, Reminder>, channelRef: string, p: GuideProgram) => !!rem[keyOf(channelRef, p)];

const fmt = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

export async function toggleReminder(channelRef: string, channelName: string, p: GuideProgram): Promise<void> {
  const key = keyOf(channelRef, p);
  const cur = remindersStore.get()[key];
  if (cur) {
    remindersStore.set(({ [key]: _, ...rest }) => rest);
    if (native()) await LocalNotifications.cancel({ notifications: [{ id: cur.nid }] }).catch(() => {});
    toast(tr("Rappel supprimé"), 'info');
    return;
  }
  if (await addReminder(channelRef, channelName, p)) toast(tr("Rappel programmé : {0} à {1}", [p.title, fmt(p.start)]), 'ok');
}

/** Programme un rappel sans rien dire de plus (faux si les notifications sont refusées ou s'il existe déjà) */
export async function addReminder(channelRef: string, channelName: string, p: GuideProgram): Promise<boolean> {
  const key = keyOf(channelRef, p);
  if (remindersStore.get()[key]) return false;
  const nid = Math.floor(Math.random() * 2_000_000_000);
  if (native()) {
    const perm = await LocalNotifications.requestPermissions().catch(() => ({ display: 'denied' }));
    if (perm.display !== 'granted') {
      toast(tr("Autorise les notifications de Media Hub pour recevoir les rappels"), 'err');
      return false;
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          id: nid,
          title: p.title,
          body: tr("À {0} sur {1}", [fmt(p.start), channelName]),
          schedule: { at: new Date(Math.max(Date.now() + 5000, p.start - LEAD)), allowWhileIdle: true },
          extra: { channelRef },
        },
      ],
    });
  }
  remindersStore.set((s) => ({ ...s, [key]: { nid, channelRef, channelName, title: p.title, start: p.start } }));
  armInApp();
  return true;
}

/** Marathon programmé : une notification à l'heure dite, qui ouvre sa page */
export async function marathonReminder(title: string, at: number): Promise<void> {
  if (!native()) return;
  const perm = await LocalNotifications.requestPermissions().catch(() => ({ display: 'denied' }));
  if (perm.display !== 'granted') return;
  await LocalNotifications.schedule({ notifications: [{ id: 27_000_001, title, body: tr("Le marathon commence"), schedule: { at: new Date(at), allowWhileIdle: true }, extra: { route: '/marathon' } }] });
}

/* Dans l'app ouverte (et dans le navigateur, sans notifications) : un message au bon moment */
const armed = new Map<string, number>();
function armInApp(): void {
  for (const [key, r] of Object.entries(remindersStore.get())) {
    if (armed.has(key)) continue;
    const wait = r.start - LEAD - Date.now();
    if (wait < 0 || wait > 2 ** 31 - 1) continue;
    armed.set(
      key,
      window.setTimeout(() => {
        armed.delete(key);
        if (!remindersStore.get()[key]) return;
        toast(tr("{0} commence à {1} sur {2}", [r.title, fmt(r.start), r.channelName]), 'info', { label: tr("Regarder"), run: () => navigate(routes.play(r.channelRef)) });
      }, wait),
    );
  }
}

export function initReminders(): void {
  // Rappels passés : nettoyés
  const now = Date.now();
  remindersStore.set((s) => Object.fromEntries(Object.entries(s).filter(([, r]) => r.start > now - 3600_000)));
  armInApp();
  if (native()) {
    void LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      const ref = (a.notification.extra as { channelRef?: string } | undefined)?.channelRef;
      if (ref) navigate(routes.play(ref));
    }).catch(() => {});
  }
}
