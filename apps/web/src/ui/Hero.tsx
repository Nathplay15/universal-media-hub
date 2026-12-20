import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { Icon } from './icons';
import { Img } from './Img';
import { navigate, routes } from '../lib/router';
import { playItem } from '../lib/actions';
import { fmtDuration, typeLabel } from '../lib/format';
import { useSettings } from '../lib/store';
import { tr } from '../i18n';

const MS = 8000;

export function Hero({ items }: { items: MediaItem[] }) {
  const s = useSettings();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const n = items.length;

  useEffect(() => {
    if (!s.heroAutoplay || paused || n < 2) return;
    const t = window.setTimeout(() => setI((x) => (x + 1) % n), MS);
    return () => window.clearTimeout(t);
  }, [i, n, paused, s.heroAutoplay]);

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
    >
      {items.map((x, k) => (
        <div key={x.id} className={`hero-slide ${k === i ? 'active' : ''}`} aria-hidden={k !== i}>
          {Math.abs(k - i) <= 1 || (i === n - 1 && k === 0) ? <Img className="bg" src={x.backdrop ?? x.thumb ?? x.poster} eager={k === 0} /> : null}
        </div>
      ))}
      <div className="hero-shade" />
      <div className="hero-body" key={it.id}>
        <div className="fade-in">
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
          {it.overview && <p className="hero-overview">{it.overview}</p>}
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
            <button key={x.id} className={`hero-dot ${k === i ? 'active' : ''}`} onClick={() => setI(k)} aria-label={tr("Diapositive {0}", [k + 1])} style={paused && k === i ? { ['--hero-ms' as string]: '999s' } : undefined} />
          ))}
        </div>
      )}
    </header>
  );
}
