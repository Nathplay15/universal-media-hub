import type { CSSProperties } from 'react';
import type { MixKind, Moment } from '../lib/mixes';
import { navigate } from '../lib/router';
import { Icon } from './icons';
import { tr } from '../i18n';

export function mixInfo(kind: MixKind): { title: string; sub: string; empty: string; icon: string } {
  if (kind.startsWith('decade-')) {
    const d = kind.slice(7);
    return { title: tr("Années {0}", [d]), sub: tr("Des albums des années {0} pris au hasard dans ta musique", [d]), empty: tr("Aucun album de cette décennie dans tes bibliothèques musicales."), icon: 'disc' };
  }
  if (kind.startsWith('genre-')) {
    const g = kind.slice(6);
    return { title: g, sub: tr("Un mélange de {0} tiré de tes bibliothèques", [g]), empty: tr("Aucun album de ce genre dans tes bibliothèques musicales."), icon: 'music' };
  }
  if (kind.startsWith('moment-')) {
    const [title, sub, icon] = {
      morning: [tr("Matin en douceur"), tr("Pop, folk et soul pour bien commencer"), 'sun'],
      sport: [tr("Sport"), tr("Rock, électro et rap pour garder le rythme"), 'zap'],
      focus: [tr("Concentration"), tr("Classique, ambient et instrumental"), 'headphones'],
      evening: [tr("Soirée calme"), tr("Jazz, blues et soul"), 'moon'],
      party: [tr("Fête"), tr("Disco, dance et tubes latins"), 'sparkles'],
    }[kind.slice(7) as Moment];
    return { title, sub, icon, empty: tr("Aucun album de ta musique n'a un genre qui convient à ce moment.") };
  }
  switch (kind) {
    case 'top':
      return { title: tr("Les plus écoutés"), sub: tr("Tes titres préférés, d'après ce que tu écoutes"), empty: tr("Écoute de la musique : tes titres les plus joués apparaîtront ici."), icon: 'star' };
    case 'recent':
      return { title: tr("Écoutés récemment"), sub: tr("Les derniers titres que tu as lancés"), empty: tr("Écoute de la musique : tes derniers titres apparaîtront ici."), icon: 'history' };
    case 'new':
      return { title: tr("Ajouts du mois"), sub: tr("Les albums arrivés ce mois-ci sur tes serveurs"), empty: tr("Rien de nouveau ce mois-ci dans tes bibliothèques musicales."), icon: 'sparkles' };
    case 'unheard':
      return { title: tr("Jamais écoutés"), sub: tr("Des titres de ta bibliothèque que tu n'as encore jamais lancés"), empty: tr("Tu as déjà tout écouté… ou aucune bibliothèque musicale n'est disponible."), icon: 'eye-off' };
    default:
      return { title: tr("Favoris oubliés"), sub: tr("Des titres en favoris que tu n'as pas écoutés depuis un mois"), empty: tr("Aucun favori oublié : ajoute des titres à Ma liste et ils reviendront ici s'ils restent sans écoute."), icon: 'heart' };
  }
}

/** Classe de couleur de la pochette : les mix décennie / genre partagent une teinte calculée */
function artClass(kind: MixKind): string {
  if (kind.startsWith('decade-')) return 'mix-decade';
  if (kind.startsWith('genre-')) return 'mix-genre';
  if (kind.startsWith('moment-')) return `mix-genre mix-${kind.slice(7)}`;
  return `mix-${kind}`;
}

function hue(kind: string): number {
  let h = 0;
  for (const c of kind) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function MixArt({ kind }: { kind: MixKind }) {
  return (
    <div className={`mix-art ${artClass(kind)}`} style={{ '--h': hue(kind) } as CSSProperties}>
      <Icon name={mixInfo(kind).icon} size={34} />
      {(kind.startsWith('decade-') || kind.startsWith('genre-')) && <span className="mix-art-label">{kind.startsWith('decade-') ? kind.slice(7) : kind.slice(6)}</span>}
    </div>
  );
}

export function MixTile({ kind, count }: { kind: MixKind; count?: number }) {
  const info = mixInfo(kind);
  return (
    <button className="mix-tile" onClick={() => navigate(`/mix/${encodeURIComponent(kind)}`)}>
      <MixArt kind={kind} />
      <div className="mix-tile-t">{info.title}</div>
      <div className="mix-tile-s">{count !== undefined ? tr("{0} titres", [count]) : tr("Mix")}</div>
    </button>
  );
}
