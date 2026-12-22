import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { MediaItem } from '@umh/types';
import { settingsStore } from './store';
import { isKids } from './profiles';
import { tr } from '../i18n';

export const DIGEST_ID = 770011;

/** Titres arrivés depuis une semaine, le plus récent d'abord */
export function newThisWeek(items: MediaItem[], now = Date.now()): MediaItem[] {
  const at = (i: MediaItem) => Date.parse(i.dateAdded ?? '') || 0;
  return items.filter((i) => at(i) > now - 7 * 86400_000 && at(i) <= now + 86400_000).sort((a, b) => at(b) - at(a));
}

/** Rappel chaque dimanche à 18 h, seulement si les notifications sont déjà permises */
export async function planDigest(): Promise<void> {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('LocalNotifications')) return;
  const on = settingsStore.get().weeklyDigest && !isKids && (await LocalNotifications.checkPermissions()).display === 'granted';
  await LocalNotifications.cancel({ notifications: [{ id: DIGEST_ID }] }).catch(() => {});
  if (!on) return;
  await LocalNotifications.schedule({
    notifications: [{ id: DIGEST_ID, title: tr("Ta semaine sur Media Hub"), body: tr("Les nouveautés de tes serveurs et les épisodes à venir"), extra: { route: '/week' }, schedule: { on: { weekday: 1, hour: 18, minute: 0 }, allowWhileIdle: true } }],
  });
}
