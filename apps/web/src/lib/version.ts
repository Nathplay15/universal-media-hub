/** Version de l'app (injectée au build de la release) */
export const APP_VERSION: string = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? 'dev';

/**
 * Version du code natif (plugins Java) dont cette interface a besoin. Doit rester égale à
 * LiveUpdatePlugin.NATIVE_API : à augmenter des deux côtés dès que le web appelle un plugin
 * ou une méthode native nouvelle, pour que la mise à jour rapide ne soit pas proposée à un APK trop ancien.
 */
export const REQUIRED_NATIVE = 12;
