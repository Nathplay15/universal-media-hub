import { useEffect, useState } from 'react';
import { addSharedLink, getItem } from '../direct/engine';
import { navigate, routes } from '../lib/router';
import { playQueue } from '../player/audioStore';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { tr } from '../i18n';
import { isKids } from '../lib/profiles';

/** Premier lien http(s) d'un texte partagé (« Regarde ça https://… ») */
export function firstUrl(text: string): string | null {
  const m = /https?:\/\/[^\s<>"']+/i.exec(text);
  return m ? m[0].replace(/[).,;!?]+$/, '') : null;
}

/** « Ouvrir avec Media Hub » : lit tout de suite le lien vidéo ou audio reçu d'une autre app */
export function OpenLinkPage({ text }: { text: string }) {
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const url = firstUrl(text);
    if (isKids) {
      setErr(tr("Les liens venant d'autres apps ne s'ouvrent pas dans un profil enfant."));
      return;
    }
    if (!url) {
      setErr(tr("Aucun lien à lire dans ce partage."));
      return;
    }
    const ref = addSharedLink(url);
    void getItem(ref).then((it) => {
      if (it?.type === 'track') {
        playQueue([it]);
        navigate(routes.home(), true);
      } else navigate(routes.play(ref, '&start=0'), true);
    }).catch((e: Error) => setErr(e.message));
  }, [text]);
  return (
    <div className="page">
      <TopBar back title={tr("Ouvrir un lien")} />
      {err ? <Empty icon="link" title={tr("Lecture impossible")} text={err} /> : <div style={{ display: 'grid', placeItems: 'center', height: '50vh' }}><div className="spinner" /></div>}
    </div>
  );
}
