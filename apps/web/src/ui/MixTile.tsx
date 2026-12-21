import type { MixKind } from '../lib/mixes';
import { navigate } from '../lib/router';
import { Icon } from './icons';
import { tr } from '../i18n';

export function mixInfo(kind: MixKind): { title: string; sub: string; empty: string; icon: string } {
  switch (kind) {
    case 'top':
      return { title: tr("Les plus écoutés"), sub: tr("Tes titres préférés, d'après ce que tu écoutes"), empty: tr("Écoute de la musique : tes titres les plus joués apparaîtront ici."), icon: 'star' };
    case 'recent':
      return { title: tr("Écoutés récemment"), sub: tr("Les derniers titres que tu as lancés"), empty: tr("Écoute de la musique : tes derniers titres apparaîtront ici."), icon: 'history' };
    default:
      return { title: tr("Favoris oubliés"), sub: tr("Des titres en favoris que tu n'as pas écoutés depuis un mois"), empty: tr("Aucun favori oublié : ajoute des titres à Ma liste et ils reviendront ici s'ils restent sans écoute."), icon: 'heart' };
  }
}

export function MixArt({ kind }: { kind: MixKind }) {
  return (
    <div className={`mix-art mix-${kind}`}>
      <Icon name={mixInfo(kind).icon} size={34} />
    </div>
  );
}

export function MixTile({ kind, count }: { kind: MixKind; count: number }) {
  const info = mixInfo(kind);
  return (
    <button className="mix-tile" onClick={() => navigate(`/mix/${kind}`)}>
      <MixArt kind={kind} />
      <div className="mix-tile-t">{info.title}</div>
      <div className="mix-tile-s">{tr("{0} titres", [count])}</div>
    </button>
  );
}
