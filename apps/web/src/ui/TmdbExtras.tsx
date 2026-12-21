import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { tmdbInfo, type TmdbInfo } from '../lib/tmdb';
import { openExternal } from '../lib/external';
import { initials } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { Section } from './Row';
import { openSeerr, seerrClient } from './SeerrRow';
import { Img } from './Img';
import { Icon } from './icons';
import { ProviderList } from './ProviderList';
import { tr } from '../i18n';

/** Fiche enrichie par TMDB : bande-annonce, où regarder, distribution (si la source n'en donne pas), recommandations */
export function TmdbExtras({ item, hasCast, part }: { item: MediaItem; hasCast?: boolean; part: 'top' | 'bottom' }) {
  const [info, setInfo] = useState<TmdbInfo | null>(null);
  useEffect(() => {
    let alive = true;
    setInfo(null);
    tmdbInfo(item).then((i) => alive && setInfo(i)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [item.id, item.extra?.tmdbId, item.extra?.imdbId]);
  if (!info) return null;
  if (part === 'bottom')
    return info.recommendations.length > 0 ? (
      <Section title={tr("Recommandations")} sub="TMDB">
        <div className="row-scroll">
          {info.recommendations.map((r) => (
            <button key={`${r.type}${r.id}`} className="card" onClick={() => void seerrClient().then((c) => (c ? openSeerr({ mediaType: r.type, id: r.id }) : navigate(routes.search(r.title))))} aria-label={r.title}>
              <div className="card-media"><Img src={r.poster} alt="" fallback={<div className="card-fallback"><Icon name={r.type === 'tv' ? 'tv' : 'film'} size={30} /><span>{r.title}</span></div>} /></div>
              <div className="card-title">{r.title}</div>
              {r.year && <div className="card-sub">{r.year}</div>}
            </button>
          ))}
        </div>
      </Section>
    ) : null;
  return (
    <>
      {((info.trailer && !item.extra?.trailerUrl) || info.streaming.length > 0 || info.rentBuy.length > 0) && (
        <div className="seerr-block" style={{ padding: '0 var(--pad)', marginTop: 22 }}>
          {info.trailer && !item.extra?.trailerUrl && (
            <button className="btn btn-soft" style={{ marginBottom: 14 }} onClick={() => openExternal(`https://www.youtube.com/watch?v=${info.trailer}`)}>
              <Icon name="play" size={18} /> {tr("Bande-annonce")}
            </button>
          )}
          {(info.streaming.length > 0 || info.rentBuy.length > 0) && (
            <>
              <h3>{tr("Où regarder")}</h3>
              {info.streaming.length > 0 && <ProviderList label={tr("Abonnement")} list={info.streaming} title={info.title} />}
              {info.rentBuy.length > 0 && <ProviderList label={tr("Location / achat")} list={info.rentBuy} title={info.title} />}
              <div className="seerr-note">{tr("Touche un service pour y chercher le titre · données JustWatch via TMDB.")}</div>
            </>
          )}
        </div>
      )}
      {!hasCast && info.cast.length > 0 && (
        <Section title={tr("Distribution")}>
          <div className="row-scroll">
            {info.cast.map((p, i) => (
              <button key={`${p.name}${i}`} className="person" onClick={() => navigate(routes.person(p.name, { provider: item.provider, image: p.image }))}>
                <div className="person-img"><Img src={p.image} fallback={<span>{initials(p.name)}</span>} /></div>
                <div className="person-name">{p.name}</div>
                {p.role && <div className="person-role">{p.role}</div>}
              </button>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
