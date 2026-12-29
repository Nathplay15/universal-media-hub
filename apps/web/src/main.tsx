import { loadLanguage, tr } from './i18n';

// La langue est chargée avant le reste de l'app : les textes traduits au chargement des modules sont justes
void loadLanguage().finally(() =>
  import('./boot').catch((e: Error) => {
    // L'app n'a pas pu démarrer : un message et un bouton plutôt qu'un écran noir
    const root = document.getElementById('root')!;
    const box = document.createElement('div');
    box.style.cssText = 'min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:30px;background:#0b0b0f;color:#f5f5fa;font:16px/1.5 sans-serif;text-align:center';
    const p = document.createElement('p');
    p.textContent = `${tr("L'app n'a pas pu démarrer.")} ${e.message}`;
    const b = document.createElement('button');
    b.textContent = tr("Recharger l'app");
    b.style.cssText = 'padding:14px 24px;border-radius:14px;border:0;background:#7c5cff;color:#fff;font:600 16px sans-serif';
    b.onclick = () => location.reload();
    box.append(p, b);
    root.replaceChildren(box);
    b.focus();
  }),
);
