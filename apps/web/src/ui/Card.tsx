import { memo, useRef } from 'react';
import type { MediaItem } from '@umh/types';
import { Img } from './Img';
import { Icon } from './icons';
import { openItem } from '../lib/actions';
import { showActions } from './ItemActions';
import { epCode, subLine } from '../lib/format';
import { useSettings } from '../lib/store';
import { haptic } from '../lib/theme';

export type CardShape = 'poster' | 'landscape' | 'square' | 'circle';

const TYPE_ICON: Record<string, string> = {
  movie: 'film', show: 'tv', season: 'tv', episode: 'tv', track: 'music', channel: 'live', video: 'film', folder: 'folder-fill',
  album: 'disc', artist: 'user', podcast: 'podcast', playlist: 'queue', collection: 'layers', book: 'headphones', comic: 'book-open', photo: 'image', game: 'gamepad',
};

export function shapeFor(it: MediaItem): CardShape {
  if (it.type === 'album' || it.type === 'track' || it.type === 'podcast' || it.type === 'book' || it.type === 'channel' || it.type === 'playlist' || it.type === 'photo') return 'square';
  if (it.type === 'artist') return 'circle';
  if (it.type === 'episode' || it.type === 'video') return 'landscape';
  return 'poster';
}

/** Gestion appui long (menu d'actions) + clic. */
export function usePress(it: MediaItem, onPress?: () => void) {
  const timer = useRef<number | undefined>(undefined);
  const long = useRef(false);
  const keyHeld = useRef(false);
  const startPos = useRef<{ x: number; y: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      long.current = false;
      startPos.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        long.current = true;
        haptic(18);
        showActions(it);
      }, 480);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (startPos.current && Math.hypot(e.clientX - startPos.current.x, e.clientY - startPos.current.y) > 10) window.clearTimeout(timer.current);
    },
    onPointerUp: () => window.clearTimeout(timer.current),
    onPointerCancel: () => window.clearTimeout(timer.current),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      window.clearTimeout(timer.current);
      if (!long.current) showActions(it);
      long.current = true;
    },
    onClick: () => {
      if (long.current) return;
      (onPress ?? (() => openItem(it)))();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ContextMenu' || (e.key === 'Enter' && e.shiftKey) || e.key === 'Menu') {
        e.preventDefault();
        showActions(it);
        return;
      }
      // Télécommande : OK court = ouvrir, OK maintenu = menu d'actions
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.repeat || keyHeld.current) return;
        keyHeld.current = true;
        long.current = false;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          long.current = true;
          showActions(it);
        }, 550);
      }
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter' || !keyHeld.current) return;
      keyHeld.current = false;
      window.clearTimeout(timer.current);
      if (!long.current) (onPress ?? (() => openItem(it)))();
    },
  };
}

function Fallback({ it }: { it: MediaItem }) {
  return (
    <div className="card-fallback">
      <Icon name={TYPE_ICON[it.type] ?? 'film'} size={30} />
      <span>{it.title}</span>
    </div>
  );
}

export const Card = memo(function Card({ it, shape, onPress, hideTitle, subtitle }: { it: MediaItem; shape?: CardShape; onPress?: () => void; hideTitle?: boolean; subtitle?: string }) {
  const s = useSettings();
  const sh = shape ?? shapeFor(it);
  const press = usePress(it, onPress);
  const prog = it.progress !== undefined && it.progress > 0.01 && it.progress < 0.98 ? it.progress : undefined;
  const img = sh === 'landscape' ? it.thumb ?? it.backdrop ?? it.poster : it.poster ?? (sh === 'square' ? it.thumb : undefined);
  const tint = sh === 'landscape' ? it.extra?.tintWide ?? it.extra?.tint : it.extra?.tint;
  const spoiler = s.blurSpoilers && it.type === 'episode' && !it.watched && sh === 'landscape';
  const cls = sh === 'landscape' ? 'wide' : sh === 'square' ? 'square' : sh === 'circle' ? 'circle' : '';
  const sub = subtitle ?? (sh === 'landscape' && it.type === 'episode' ? [epCode(it), it.title].filter(Boolean).join(' · ') : subLine(it));
  const title = sh === 'landscape' && it.type === 'episode' && it.seriesTitle ? it.seriesTitle : it.title;

  return (
    <button className={`card ${cls} ${it.type === 'channel' ? 'channel' : ''} ${spoiler ? 'blur-spoiler' : ''}`} {...press} aria-label={it.title}>
      <div className="card-media" style={img && typeof tint === 'string' && it.type !== 'channel' ? { backgroundColor: tint } : undefined}>
        <Img src={img} alt="" fallback={<Fallback it={it} />} />
        {(prog !== undefined || sh === 'landscape') && <div className="card-grad" />}
        <div className="card-badge-tl">
          {it.type === 'channel' && it.extra?.live !== false && <span className="badge live">DIRECT</span>}
          {Array.isArray(it.extra?.versions) && <span className="badge">×{(it.extra.versions as string[]).length}</span>}
          {it.mediaInfo?.resolution === '4K' && sh !== 'square' && <span className="badge">4K</span>}
        </div>
        <div className="card-badge-tr">
          {it.watched ? (
            <span className="badge ok"><Icon name="check" size={13} strokeWidth={3.2} /></span>
          ) : it.unplayedCount ? (
            <span className="badge accent">{it.unplayedCount > 99 ? '99+' : it.unplayedCount}</span>
          ) : it.favorite ? (
            <span className="badge"><Icon name="heart-fill" size={11} /></span>
          ) : null}
        </div>
        {sh === 'landscape' && it.logo && !prog ? <Img src={it.logo} className="card-wide-logo" /> : null}
        {prog !== undefined && (
          <div className="card-progress">
            <div style={{ width: `${Math.round(prog * 100)}%` }} />
          </div>
        )}
        {sh === 'landscape' && <div className="card-play"><span><Icon name="play" size={22} /></span></div>}
      </div>
      {!hideTitle && (
        <>
          <div className="card-title">{title}</div>
          {sub && (
            <div className="card-sub">
              {/* La note reste visible : c'est le reste du texte qui se coupe */}
              <span className="t">{sub}</span>
              {s.showRatings && it.rating && sh === 'poster' ? <span className="r">★ {it.rating.toFixed(1)}</span> : null}
            </div>
          )}
        </>
      )}
    </button>
  );
});
