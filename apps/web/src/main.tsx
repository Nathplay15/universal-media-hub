import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import App from './App';
import { initTheme } from './lib/theme';
import { initSpatialNav } from './lib/spatial';
import { initProgressSync } from './direct/engine';
import { initAutoPodcasts } from './lib/downloadActions';
import { initReminders } from './lib/reminders';
import { initUpdates } from './lib/updates';
import { flushOfflineProgress } from './direct/engine';
import { resumeLanDownloads, resumePageDownloads } from './lib/downloadActions';
import { listenWidget } from './lib/widget';
import './styles.css';

initTheme();
initSpatialNav();
initProgressSync();
initAutoPodcasts();
initReminders();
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
    <App />
  </React.StrictMode>,
);
