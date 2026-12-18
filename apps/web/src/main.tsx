import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import App from './App';
import { initTheme } from './lib/theme';
import { initSpatialNav } from './lib/spatial';
import './styles.css';

initTheme();
initSpatialNav();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
