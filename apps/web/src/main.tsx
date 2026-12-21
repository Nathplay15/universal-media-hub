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
import './styles.css';

initTheme();
initSpatialNav();
initProgressSync();
initAutoPodcasts();
initReminders();
initUpdates();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
