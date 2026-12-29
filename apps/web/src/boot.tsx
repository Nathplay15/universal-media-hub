import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import App from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { initTheme } from './lib/theme';
import { startErrorLog } from './lib/diag';
import { initSpatialNav } from './lib/spatial';
import { initProgressSync } from './direct/engine';
import { initAutoPodcasts } from './lib/downloadActions';
import { initReminders } from './lib/reminders';
import { initNewEpisodes } from './lib/newEpisodes';
import { initCarLibrary } from './lib/carLibrary';
import { initBackground } from './lib/background';
import { initUpdates } from './lib/updates';
import { flushOfflineProgress } from './direct/engine';
import { resumeLanDownloads, resumePageDownloads } from './lib/downloadActions';
import { protectPins } from './lib/pin';
import { listenWidget } from './lib/widget';
import './styles.css';
import { Capacitor } from '@capacitor/core';
import { NativePlayer } from './plugins';

// Box TV (Fire TV, Android TV) : mode allégé (pas de flou ni de défilement animé), mémorisé pour le prochain démarrage
const TV_UA = /\bAFT[A-Z0-9]|Android TV|GoogleTV|BRAVIA|SmartTV|\bTV\b.*Android/i;
const setTv = (on: boolean) => document.documentElement.classList.toggle('tv', on);
setTv(localStorage.getItem('umh_is_tv') === '1' || TV_UA.test(navigator.userAgent));
if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativePlayer')) {
  void NativePlayer.isAvailable()
    .then((r) => {
      const tv = !!r.tv || TV_UA.test(navigator.userAgent);
      localStorage.setItem('umh_is_tv', tv ? '1' : '0');
      setTv(tv);
    })
    .catch(() => {});
}

startErrorLog();
void protectPins().catch(() => {});
initTheme();
initSpatialNav();
initProgressSync();
initAutoPodcasts();
initReminders();
initNewEpisodes();
initBackground();
initCarLibrary();
initUpdates();
listenWidget();
// BD lues hors ligne : progression renvoyée, téléchargements interrompus repris
const syncOffline = () => {
  void flushOfflineProgress();
  void resumePageDownloads();
  void resumeLanDownloads();
};
window.setTimeout(syncOffline, 4000);
window.addEventListener('online', syncOffline);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
