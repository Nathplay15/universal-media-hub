import { Capacitor } from '@capacitor/core';
import { Biometric } from '../plugins';
import { tr } from '../i18n';

export async function biometricAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Biometric')) return false;
  return Biometric.available().then((r) => r.available).catch(() => false);
}

/** Demande l'empreinte ; false si annulée, refusée ou indisponible (le code reste possible) */
export async function verifyBiometric(title: string): Promise<boolean> {
  if (!(await biometricAvailable())) return false;
  return Biometric.verify({ title, subtitle: tr("Touche le capteur d'empreinte"), cancel: tr("Utiliser le code") }).then((r) => r.ok).catch(() => false);
}
