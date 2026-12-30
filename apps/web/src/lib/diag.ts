import { Capacitor } from '@capacitor/core';
import type { ProviderStatus } from '@umh/types';
import { APP_VERSION } from './version';
import { imgDiag } from './imgDiag';
import { settingsStore } from './store';

/** Dernières erreurs rencontrées par l'app, pour le rapport de diagnostic (mémoire seulement) */
export const errorLog: { at: number; text: string }[] = [];

export function noteError(text: string): void {
  const t = clean(text).slice(0, 300);
  if (!t || errorLog[0]?.text === t) return;
  errorLog.unshift({ at: Date.now(), text: t });
  errorLog.length = Math.min(errorLog.length, 40);
}

/** Retire ce qui est privé : adresses de serveurs, jetons, identifiants, e-mails */
export function clean(text: string): string {
  return text
    .replace(/\b(https?|wss?|smb|ftp|sftp):\/\/[^\s"'<>)]+/gi, (u) => {
      const path = u.replace(/^[a-z]+:\/\/[^/?#]*/i, '').split(/[?#]/)[0];
      return `${u.split(':')[0]}://…${path.replace(/[0-9a-f]{16,}|[0-9a-f-]{32,}/gi, '…').slice(0, 60)}`;
    })
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '…@…')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '…')
    .replace(/((?:token|key|password|passwd|secret|auth\w*)["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi, '$1…')
    .replace(/\b[0-9a-f]{24,}\b/gi, '…');
}

export function startErrorLog(): void {
  window.addEventListener('error', (e) => noteError(e.message || String(e.error ?? '')));
  window.addEventListener('unhandledrejection', (e) => noteError(String((e.reason as Error)?.message ?? e.reason ?? '')));
}

export function deviceLines(): [string, string][] {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { type?: string; effectiveType?: string } };
  const ua = navigator.userAgent;
  return [
    ['Media Hub', APP_VERSION],
    ['Android', `${/Android ([\d.]+)/.exec(ua)?.[1] ?? '?'} · ${/;\s*([^;)]+?)(?: Build|\))/.exec(ua)?.[1] ?? Capacitor.getPlatform()}`],
    ['WebView', /Chrome\/([\d.]+)/.exec(ua)?.[1] ?? '?'],
    ['Écran', `${Math.round(screen.width)}×${Math.round(screen.height)} @${window.devicePixelRatio}`],
    ['Mémoire / cœurs', `${nav.deviceMemory ?? '?'} Go / ${nav.hardwareConcurrency ?? '?'}`],
    ['Réseau', navigator.onLine ? nav.connection?.type ?? nav.connection?.effectiveType ?? 'en ligne' : 'hors ligne'],
    ['TV', document.documentElement.classList.contains('tv') ? 'oui' : 'non'],
  ];
}

/** Rapport à partager : rien de privé (ni adresse, ni compte, ni titre) */
export function buildReport(sources: (ProviderStatus & { ms?: number })[], tests: string[] = []): string {
  const s = settingsStore.get();
  return [
    '# Media Hub — diagnostic',
    ...deviceLines().map(([k, v]) => `${k} : ${v}`),
    `Lecteur : ${s.videoPlayer} · langue : ${s.language ?? 'auto'} · thème : ${s.theme}`,
    `Images : ${imgDiag.ok} chargées, ${imgDiag.failed.length} en échec`,
    '',
    '## Sources',
    ...sources.map((x, i) => `${i + 1}. ${x.type} : ${!x.enabled ? 'désactivée' : x.healthy ? `OK (${x.ms ?? '?'} ms) ${clean(x.detail ?? '')}` : `ERREUR ${clean(x.error ?? '')}`}`),
    '',
    ...(tests.length ? ['## Essais', ...tests, ''] : []),
    '## Dernières erreurs',
    ...(errorLog.length ? errorLog.slice(0, 20).map((e) => `${new Date(e.at).toISOString().slice(11, 19)} ${e.text}`) : ['aucune']),
  ].join('\n');
}
