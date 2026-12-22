import { useCallback, useEffect, useState } from 'react';
import { getSources } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import { castStore } from '../lib/cast';
import { useSettings, useStore } from '../lib/store';
import { haptic } from '../lib/theme';
import { navigate, routes } from '../lib/router';
import { sendTvCommand, takeFromTv, tvInfo, type TvInfo } from '../lib/tvRemote';
import { showCastPanel } from '../ui/CastUi';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/** Toutes les télécommandes : diffusion en cours, app de la télé, Kodi */
export default function RemotesPage() {
  const cast = useStore(castStore, (s) => s.device);
  const tv = useSettings().tvAddress;
  const [kodis, setKodis] = useState<DirectSource[] | null>(null);
  useEffect(() => void getSources().then((l) => setKodis(l.filter((s) => s.type === 'kodi' && s.enabled))).catch(() => setKodis([])), []);
  // Une seule possibilité : on y va directement
  useEffect(() => {
    if (cast) showCastPanel();
    else if (!tv && kodis?.length === 1) navigate(routes.remote(kodis[0].id), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast?.id, kodis]);
  return (
    <div className="page">
      <TopBar back title={tr("Télécommande")} />
      {cast && <div className="list"><button className="list-item" onClick={showCastPanel}><span className="list-thumb sq"><Icon name="cast" size={20} /></span><span className="list-body"><span className="list-title">{cast.name}</span><span className="list-sub">{tr("Diffusion en cours")}</span></span></button></div>}
      {tv && <TvPad />}
      {!!kodis?.length && (tv || kodis.length > 1 || cast) && (
        <div className="list">
          {kodis.map((k) => <button key={k.id} className="list-item" onClick={() => navigate(routes.remote(k.id))}><span className="list-thumb sq"><Icon name="tv" size={20} /></span><span className="list-body"><span className="list-title">{k.name}</span><span className="list-sub">Kodi</span></span></button>)}
        </div>
      )}
      {kodis && !kodis.length && !tv && !cast && (
        <Empty icon="remote" title={tr("Aucune télé reliée")} text={tr("Relie l'app de ta TV, ajoute Kodi, ou lance une diffusion : la télécommande s'affichera ici.")}><button className="btn btn-accent" onClick={() => navigate(routes.settings('tv'))}>{tr("Relier ma TV")}</button></Empty>
      )}
    </div>
  );
}

/** Télécommande de l'app Media Hub ouverte sur la télé */
function TvPad() {
  const [info, setInfo] = useState<TvInfo | null | undefined>(undefined);
  const [text, setText] = useState('');
  const poll = useCallback(() => void tvInfo().then(setInfo), []);
  useEffect(() => {
    poll();
    const t = window.setInterval(() => !document.hidden && poll(), 3000);
    return () => window.clearInterval(t);
  }, [poll]);
  const key = (k: string) => () => {
    haptic(12);
    void sendTvCommand({ cmd: 'key', k }).then(() => window.setTimeout(poll, 400)).catch((e: Error) => toast(e.message, 'err'));
  };
  return (
    <>
      <div className="remote-np">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="muted" style={{ fontSize: '.8rem' }}>{info === null ? tr("Hors ligne") : info?.name ?? '…'}</div>
          <div style={{ fontWeight: 800, fontSize: '1.1rem', marginTop: 2 }}>{info?.title || (info === null ? tr("TV injoignable : vérifie que l'app est ouverte et sur le même Wi-Fi") : tr("Rien en lecture"))}</div>
          {info?.sub && <div className="muted">{info.sub}</div>}
        </div>
        {info?.now && <button className="btn btn-accent btn-sm" onClick={() => void takeFromTv(info.now!).catch((e: Error) => toast(e.message, 'err'))}><Icon name="phone" size={17} /> {tr("Continuer ici")}</button>}
      </div>
      <div className="dpad">
        <button className="up" onClick={key('up')} aria-label={tr("Haut")}><Icon name="chevron-up" size={30} /></button>
        <button className="left" onClick={key('left')} aria-label={tr("Gauche")}><Icon name="chevron-left" size={30} /></button>
        <button className="ok" onClick={key('ok')}>OK</button>
        <button className="right" onClick={key('right')} aria-label={tr("Droite")}><Icon name="chevron-right" size={30} /></button>
        <button className="down" onClick={key('down')} aria-label={tr("Bas")}><Icon name="chevron-down" size={30} /></button>
      </div>
      <div className="remote-row">
        <button className="icon-btn" onClick={key('back')} aria-label={tr("Retour")}><Icon name="back" /></button>
        <button className="icon-btn" onClick={key('home')} aria-label={tr("Accueil")}><Icon name="home" /></button>
        <button className="icon-btn" onClick={key('search')} aria-label={tr("Rechercher")}><Icon name="search" /></button>
      </div>
      <div className="remote-row">
        <button className="icon-btn" onClick={key('rew')} aria-label={tr("−10 s")}><Icon name="replay" /></button>
        <button className="icon-btn" onClick={key('playpause')} aria-label={tr("Lecture / pause")}><Icon name="play" /></button>
        <button className="icon-btn" onClick={key('ffw')} aria-label={tr("+10 s")}><Icon name="forward" /></button>
      </div>
      <form className="tv-type" onSubmit={(e) => { e.preventDefault(); if (text) void sendTvCommand({ cmd: 'text', v: text }).then(() => setText('')).catch((x: Error) => toast(x.message, 'err')); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={tr("Taper du texte sur la TV")} aria-label={tr("Taper du texte sur la TV")} />
        <button className="btn btn-accent" type="submit">{tr("Envoyer")}</button>
      </form>
    </>
  );
}
