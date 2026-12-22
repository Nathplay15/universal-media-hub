import { useEffect, useState } from 'react';
import { useSettings } from '../lib/store';
import { isKids } from '../lib/profiles';
import { takeFromTv, tvInfo, type TvInfo } from '../lib/tvRemote';
import { navigate } from '../lib/router';
import { Icon } from './icons';
import { toast } from './toast';
import { tr } from '../i18n';

/** Accueil du téléphone : ce qui passe sur l'app de la télé, à continuer ici */
export function TvNow() {
  const tv = useSettings().tvAddress;
  const [info, setInfo] = useState<TvInfo | null>(null);
  useEffect(() => {
    if (!tv || isKids) return setInfo(null);
    const look = () => !document.hidden && void tvInfo().then(setInfo);
    look();
    const t = window.setInterval(look, 30_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', look);
    };
  }, [tv]);
  const now = info?.now;
  if (!now) return null;
  return (
    <div className="tv-now">
      <button className="b" onClick={() => navigate('/remotes')}><Icon name="tv" size={20} /><span><small>{tr("En cours sur la TV")}</small><b>{info.title || now.title}</b></span></button>
      <button className="btn btn-accent btn-sm" onClick={() => { setInfo(null); void takeFromTv(now).catch((e: Error) => toast(e.message, 'err')); }}>{tr("Continuer ici")}</button>
    </div>
  );
}
