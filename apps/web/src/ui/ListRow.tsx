import type { MediaItem } from '@umh/types';
import { Img } from './Img';
import { Icon } from './icons';
import { Picked, usePress } from './Card';
import { useSpoiler } from './Spoiler';
import { useStore, watchedStore } from '../lib/store';
import { fmtDuration, subLine, typeLabel } from '../lib/format';
import { formatBytes, extOf } from '../direct/util';

const ICON: Record<string, string> = {
  folder: 'folder-fill', track: 'music', movie: 'film', episode: 'tv', video: 'film', album: 'disc', artist: 'user', channel: 'live', podcast: 'podcast', playlist: 'queue', collection: 'layers', book: 'headphones', comic: 'book-open', show: 'tv', season: 'tv',
};

export function ListRow({ it, onPress, playing, right }: { it: MediaItem; onPress?: () => void; playing?: boolean; right?: React.ReactNode }) {
  const press = usePress(it, onPress);
  const spoiler = useSpoiler(it);
  const watched = useStore(watchedStore, (w) => w[it.id]) ?? it.watched;
  const thumbCls = it.isFolder || it.type === 'folder' ? 'folder' : it.type === 'episode' || it.type === 'video' ? 'wide' : it.type === 'movie' || it.type === 'show' ? 'poster' : '';
  const img = thumbCls === 'wide' ? it.thumb ?? it.backdrop ?? it.poster : it.poster;
  const ext = typeof it.extra?.fileName === 'string' ? extOf(it.extra.fileName as string).toUpperCase() : '';
  const sub = it.isFolder
    ? subLine(it)
    : [subLine(it) || typeLabel(it.type), ext, it.size ? formatBytes(it.size) : ''].filter(Boolean).join(' · ');
  return (
    <button className={`list-item ${playing ? 'playing' : ''}`} {...press}>
      <div className={`list-thumb ${thumbCls} ${spoiler && thumbCls === 'wide' ? 'spoiler-img' : ''}`}>
        <Picked it={it} />
        <Img src={img} fallback={<Icon name={ICON[it.type] ?? 'film'} size={24} />} />
        {it.progress !== undefined && it.progress > 0.01 && it.progress < 0.98 && (
          <div className="card-progress" style={{ left: 4, right: 4, bottom: 4, height: 3 }}>
            <div style={{ width: `${it.progress * 100}%` }} />
          </div>
        )}
      </div>
      <div className="list-body">
        <div className="list-title">{it.type === 'episode' && it.seriesTitle && !it.extra?.path ? `${it.seriesTitle} — ${it.title}` : it.title}</div>
        <div className="list-sub">{sub}</div>
      </div>
      <div className="list-right">
        {right}
        {watched && <Icon name="check-circle" size={18} style={{ color: 'var(--ok)' }} />}
        {!right && it.duration && !it.isFolder ? <span>{fmtDuration(it.duration)}</span> : null}
        {it.isFolder ? <Icon name="chevron-right" size={18} /> : null}
      </div>
    </button>
  );
}
