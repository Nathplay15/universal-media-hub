import { useState } from 'react';
import type { MediaItem } from '@umh/types';
import { deletePlaylist, getChildren, removeFromPlaylist } from '../direct/engine';
import { Img } from './Img';
import { Icon } from './icons';
import { toast } from './toast';
import { subLine } from '../lib/format';
import { tr } from '../i18n';

/** Mode édition d'une playlist : retirer des éléments, supprimer la playlist */
export function PlaylistEditor({ playlist, items, onChange, onDone, onDeleted }: { playlist: MediaItem; items: MediaItem[]; onChange: (c: MediaItem[]) => void; onDone: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const remove = async (index: number) => {
    if (busy) return;
    setBusy(true);
    // Retrait immédiat à l'écran, puis relecture pour garder les positions du serveur à jour
    onChange(items.filter((_, i) => i !== index));
    try {
      await removeFromPlaylist(playlist.id, items, new Set([index]));
      onChange(await getChildren(playlist.id));
    } catch (e) {
      toast((e as Error).message, 'err');
      onChange(items);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    if (!window.confirm(tr("Supprimer la playlist « {0} » ?", [playlist.title]))) return;
    try {
      await deletePlaylist(playlist.id);
      toast(tr("Playlist supprimée"), 'ok');
      onDeleted();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  return (
    <div className="tracks" aria-busy={busy}>
      <div style={{ display: 'flex', gap: 10, margin: '0 0 8px' }}>
        <button className="btn btn-sm btn-accent" onClick={onDone}><Icon name="check" size={16} /> {tr("Terminé")}</button>
        <button className="btn btn-sm btn-soft" style={{ color: 'var(--danger, #ff5a5a)' }} onClick={() => void del()}><Icon name="trash" size={16} /> {tr("Supprimer la playlist")}</button>
      </div>
      {items.length === 0 && <p className="muted">{tr("Cette playlist est vide.")}</p>}
      {items.map((c, i) => (
        <div key={`${c.id}-${i}`} className="track" style={{ cursor: 'default' }}>
          <div className="pl-thumb"><Img src={c.poster ?? c.thumb} fallback={<span />} /></div>
          <div className="b">
            <div className="t">{c.title}</div>
            <div className="a">{subLine(c)}</div>
          </div>
          <button className="icon-btn" disabled={busy} onClick={() => void remove(i)} aria-label={tr("Retirer de la playlist")}><Icon name="x" size={18} /></button>
        </div>
      ))}
    </div>
  );
}
