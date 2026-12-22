import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { missingParts, tmdbEnabled, tmdbSaga, type TmdbReco } from '../lib/tmdb';
import { useApp } from '../App';
import { openSeerr } from './SeerrRow';
import { openExternal } from '../lib/external';
import { Section } from './Row';
import { Img } from './Img';
import { Icon } from './icons';
import { tr } from '../i18n';

/** Collection du serveur : films de la saga qui n'y sont pas encore (TMDB), à demander dans Seerr */
export function SagaMissing({ children }: { children: MediaItem[] }) {
  const { sources } = useApp();
  const hasSeerr = sources.some((x) => x.type === 'jellyseerr' && x.enabled);
  const [missing, setMissing] = useState<TmdbReco[]>([]);
  const seed = children.find((c) => c.type === 'movie');
  const key = children.map((c) => c.id).join('|');
  useEffect(() => {
    setMissing([]);
    if (!seed || !tmdbEnabled()) return;
    let off = false;
    void tmdbSaga(seed).then((s) => !off && s && setMissing(missingParts(s, children)));
    return () => {
      off = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!missing.length) return null;
  return (
    <Section title={missing.length === 1 ? tr("1 film de la saga n'est pas sur ton serveur") : tr("{0} films de la saga ne sont pas sur ton serveur", [missing.length])} sub="TMDB">
      <div className="row-scroll">
        {missing.map((r) => (
          <button key={r.id} className="card" onClick={() => (hasSeerr ? openSeerr({ mediaType: 'movie', id: r.id }) : openExternal(`https://www.themoviedb.org/movie/${r.id}`))} aria-label={r.title}>
            <div className="card-media"><Img src={r.poster} alt="" fallback={<div className="card-fallback"><Icon name="film" size={30} /><span>{r.title}</span></div>} /></div>
            <div className="card-title">{r.title}</div>
            {r.year && <div className="card-sub">{r.year}</div>}
          </button>
        ))}
      </div>
      <p className="muted" style={{ fontSize: '.78rem', margin: '8px var(--pad) 0' }}>{hasSeerr ? tr("Touche un titre pour le demander.") : tr("Touche un titre pour voir sa fiche sur TMDB.")}</p>
    </Section>
  );
}
