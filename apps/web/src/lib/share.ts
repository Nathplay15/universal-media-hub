import { Capacitor } from '@capacitor/core';
import { HomeWidget } from '../plugins';

/** Partage d'un texte : menu Android, menu du navigateur, sinon presse-papiers */
export async function shareText(text: string, title: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (Capacitor.isNativePlatform()) {
      await HomeWidget.share({ text, title });
      return 'shared';
    }
    if (navigator.share) {
      await navigator.share({ text, title });
      return 'shared';
    }
  } catch (e) {
    // Partage annulé par l'utilisateur : rien d'autre à faire
    if ((e as Error).name === 'AbortError') return 'failed';
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
