import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { quietUntil } from './quiet';
import { settingsStore } from './store';
import { navigate } from './router';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/** Notification Android (retardée pendant les heures calmes), sinon message dans l'app */
export async function notifyUser(n: { title: string; body: string; route?: string; urgent?: boolean }): Promise<void> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications') && document.visibilityState !== 'visible') {
    let perm = await LocalNotifications.checkPermissions().catch(() => ({ display: 'denied' }));
    if (perm.display.startsWith('prompt')) perm = await LocalNotifications.requestPermissions().catch(() => ({ display: 'denied' }));
    if (perm.display === 'granted') {
      const { quietFrom, quietTo } = settingsStore.get();
      const later = n.urgent ? null : quietUntil(quietFrom, quietTo);
      await LocalNotifications.schedule({
        notifications: [{ id: Math.floor(Math.random() * 2_000_000_000), title: n.title, body: n.body, extra: { route: n.route }, ...(later ? { schedule: { at: later, allowWhileIdle: true } } : {}) }],
      }).catch(() => {});
      return;
    }
  }
  toast(`${n.title} · ${n.body}`, 'info', n.route ? { label: tr("Voir"), run: () => navigate(n.route!) } : undefined, 7000);
}
