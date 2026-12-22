import { useEffect, useState } from 'react';
import { news, shouldShowNews } from '../lib/whatsNew';
import { APP_VERSION } from '../lib/version';
import { getSources } from '../direct/engine';
import { createStore, useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { Sheet } from './Sheet';
import { Icon } from './icons';
import { tr } from '../i18n';

const openStore = createStore('', false);
export const showNews = () => openStore.set(true);

export function WhatsNewHost() {
  const open = useStore(openStore);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    setReady(true);
    void getSources().then((s) => {
      // Laisse l'accueil s'afficher d'abord
      if (shouldShowNews(!s.length)) window.setTimeout(showNews, 1500);
    });
  }, [ready]);
  if (!open) return null;
  const close = () => openStore.set(false);
  return (
    <Sheet onClose={close} label={tr("Nouveautés")}>
      <div className="sheet-title">{tr("Nouveautés de la version {0}", [APP_VERSION])}</div>
      <div className="news-list">
        {news().map((n) => (
          <button key={n.title} className="news-item" onClick={() => { close(); if (n.route) navigate(n.route); }}>
            <span className="news-ico"><Icon name={n.icon} size={20} /></span>
            <span><b>{n.title}</b><small>{n.text}</small></span>
          </button>
        ))}
      </div>
      <div style={{ padding: '6px 20px 14px' }}><button className="btn btn-accent" style={{ width: '100%' }} onClick={close}>{tr("C'est parti")}</button></div>
    </Sheet>
  );
}
