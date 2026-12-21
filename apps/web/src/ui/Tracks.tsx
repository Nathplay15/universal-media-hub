import type { MediaItem } from '@umh/types';
import { useStore } from '../lib/store';
import { fmtDuration } from '../lib/format';
import { Icon } from './icons';
import { showActions } from './ItemActions';
import { usePress } from './Card';
import { playQueue, audioStore } from '../player/audioStore';
import { tr, locale } from '../i18n';

/** Liste de titres (album, playlist, podcast, mix) : un appui lance la file à partir de ce titre. */
export function Tracks({ items, parent }: { items: MediaItem[]; parent: MediaItem }) {
  const current = useStore(audioStore, (s) => s.queue[s.index]?.id);
  const discs = new Set(items.map((t) => t.seasonNumber ?? 1));
  return (
    <div className="tracks">
      {items.map((t, i) => (
        <div key={t.id}>
          {discs.size > 1 && (i === 0 || items[i - 1].seasonNumber !== t.seasonNumber) && <div className="section-sub" style={{ padding: '14px 0 4px' }}>{tr("Disque")} {t.seasonNumber ?? 1}</div>}
          <TrackRow t={t} i={i} items={items} parent={parent} playing={current === t.id} />
        </div>
      ))}
    </div>
  );
}

/** Un titre : appui = lecture, appui long (doigt ou OK de la télécommande) = actions */
function TrackRow({ t, i, items, parent, playing }: { t: MediaItem; i: number; items: MediaItem[]; parent: MediaItem; playing: boolean }) {
  const press = usePress(t, () => playQueue(items, i));
  return (
    <button className={`track ${playing ? 'playing' : ''}`} {...press}>
      <span className="n">{playing ? <Icon name="volume" size={16} /> : t.episodeNumber ?? i + 1}</span>
      <span className="b">
        <div className="t">{t.title}</div>
        {(t.artist && t.artist !== parent.artist) || parent.type !== 'album' ? <div className="a">{[t.artist, parent.type === 'podcast' && t.dateAdded ? new Date(t.dateAdded).toLocaleDateString(locale) : ''].filter(Boolean).join(' · ')}</div> : null}
      </span>
      <span className="d">{t.duration ? fmtDuration(t.duration) : ''}</span>
      <span className="icon-btn" style={{ width: 34, height: 34 }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); showActions(t); }}><Icon name="more-v" size={18} /></span>
    </button>
  );
}
