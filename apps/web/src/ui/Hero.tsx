import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { Icon } from './icons';
import { Img } from './Img';
import { navigate, routes } from '../lib/router';
import { playItem } from '../lib/actions';
import { fmtDuration, typeLabel } from '../lib/format';
import { useSettings } from '../lib/store';
import { tr } from '../i18n';
import { getItem, getStream, localTrailer } from '../direct/engine';
import { onMobileData } from '../lib/travel';

const MS = 8000;
/** Titres sans bande-annonce lisible (pas redemandé pendant la session) */
const noTrailer = new Set<string>();

export function Hero({ items }: { items: MediaItem[] }) {
  const s = useSettings();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const n = items.length;

  // Aperçu muet de la bande-annonce du serveur (Wi-Fi seulement, pas sur TV ni avec « Réduire les animations »)
  const [trailer, setTrailer] = useState<{ id: string; url: string } | null>(null);
  const cur = items[Math.min(i, Math.max(0, n - 1))];
  useEffect(() => {
    setTrailer(null);
    if (!cur || !s.heroTrailer || s.reduceMotion || document.documentElement.classList.contains('tv')) return;
    if (cur.type !== 'movie' && cur.type !== 'show') return;
    if (noTrailer.has(cur.id)) return;
    let off = false;
    const t = window.setTimeout(() => {
      void (async () => {
        if (await onMobileData()) return;
        // Le nombre de bandes-annonces n'est donné que par la fiche détaillée
        const full = await getItem(cur.id).catch(() => null);
        if (off || !full) return;
        const ref = full.extra?.localTrailers ? await localTrailer(cur.id).catch(() => null) : null;
        if (off) return;
        if (!ref) return void noTrailer.add(cur.id);
        const st = await getStream(ref).catch(() => null);
        if (!st?.url || st.kind !== 'direct') return void noTrailer.add(cur.id);
        if (!off) setTrailer({ id: cur.id, url: st.url });
      })();
    }, 2500);
    return () => {
      off = true;
      window.clearTimeout(t);
    };
  }, [cur?.id, s.heroTrailer, s.reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!s.heroAutoplay || paused || n < 2 || trailer) return;
    const t = window.setTimeout(() => setI((x) => (x + 1) % n), MS);
    return () => window.clearTimeout(t);
  }, [i, n, paused, s.heroAutoplay, trailer]);

  useEffect(() => {
    if (i >= n) setI(0);
  }, [n, i]);

  if (!n) return null;
  const it = items[Math.min(i, n - 1)];
  const resume = it.progress && it.progress > 0.02 && it.progress < 0.95;

  return (
    <header
      className="hero"
      style={{ ['--hero-ms' as string]: `${MS}ms` }}
      onTouchStart={(e) => {
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        setPaused(true);
      }}
      onTouchEnd={(e) => {
        const t = touch.current;
        touch.current = null;
        setPaused(false);
        if (!t) return;
        const dx = e.changedTouches[0].clientX - t.x;
        const dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) setI((x) => (x + (dx < 0 ? 1 : -1) + n) % n);
      }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      // Télécommande sur un bouton : la bannière ne change plus toute seule
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {items.map((x, k) => (
        <div key={x.id} className={`hero-slide ${k === i ? 'active' : ''}`} aria-hidden={k !== i}>
          {Math.abs(k - i) <= 1 || (i === n - 1 && k === 0) ? <Img className="bg" src={x.backdrop ?? x.thumb ?? x.poster} eager={k === 0} /> : null}
        </div>
      ))}
      {trailer && trailer.id === it.id && (
        <video
          className="hero-trailer"
          src={trailer.url}
          autoPlay
          muted
          playsInline
          // Fin de la bande-annonce (ou erreur) : retour à l'image, puis diapositive suivante
          onEnded={() => {
            setTrailer(null);
            if (n > 1) setI((x) => (x + 1) % n);
          }}
          onError={() => {
            noTrailer.add(it.id);
            setTrailer(null);
          }}
          onPlaying={(e) => e.currentTarget.classList.add('on')}
        />
      )}
      <div className="hero-shade" />
      <div className="hero-body">
        <div className="fade-in" key={it.id}>
          <div className="hero-kicker">
            <Icon name={resume ? 'history' : 'sparkles'} size={14} />
            {resume ? tr("Reprendre") : it.type === 'episode' ? tr("Nouvel épisode") : tr("À la une")}
          </div>
          {it.logo ? <Img className="hero-logo" src={it.logo} alt={it.title} fallback={<h1 className="hero-title">{it.seriesTitle ?? it.title}</h1>} /> : <h1 className="hero-title">{it.type === 'episode' && it.seriesTitle ? it.seriesTitle : it.title}</h1>}
          <div className="hero-meta">
            {it.rating ? <span style={{ color: 'var(--star)', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Icon name="star" size={14} />{it.rating.toFixed(1)}</span> : null}
            {it.type === 'episode' ? <span>{tr("S{0} · É{1} — {2}", [it.seasonNumber ?? '?', it.episodeNumber ?? '?', it.title])}</span> : <span>{typeLabel(it.type)}</span>}
            {it.year ? <><i className="dot" /><span>{it.year}</span></> : null}
            {it.duration ? <><i className="dot" /><span>{fmtDuration(it.duration)}</span></> : null}
            {it.officialRating ? <span className="tag">{it.officialRating}</span> : null}
            {it.genres?.slice(0, 2).map((g) => <span key={g} className="tag">{g}</span>)}
          </div>
          {it.overview && !(s.blurSpoilers && it.type === 'episode' && !it.watched) && <p className="hero-overview">{it.overview}</p>}
        </div>
        <div>
          <div className="hero-actions">
            <button className="btn btn-primary" onClick={() => (it.type === 'show' ? navigate(routes.item(it.id)) : playItem(it))}>
              <Icon name="play" size={20} /> {resume ? tr("Reprendre") : tr("Lecture")}
            </button>
            <button className="btn btn-glass" onClick={() => navigate(routes.item(it.id))}>
              <Icon name="info" size={20} /> {tr("Infos")}
            </button>
          </div>
        </div>
      </div>
      {n > 1 && (
        <div className="hero-dots">
          {items.map((x, k) => (
            <button tabIndex={-1} key={x.id} className={`hero-dot ${k === i ? 'active' : ''}`} onClick={() => setI(k)} aria-label={tr("Diapositive {0}", [k + 1])} style={paused && k === i ? { ['--hero-ms' as string]: '999s' } : undefined}><i /></button>
          ))}
        </div>
      )}
    </header>
  );
}
