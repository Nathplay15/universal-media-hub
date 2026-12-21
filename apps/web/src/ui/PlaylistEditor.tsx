import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { canReorderPlaylist, deletePlaylist, getChildren, movePlaylistItem, removeFromPlaylist } from '../direct/engine';
import { Img } from './Img';
import { Icon } from './icons';
import { toast } from './toast';
import { subLine } from '../lib/format';
import { tr } from '../i18n';

/** Mode édition d'une playlist : retirer des éléments, supprimer la playlist */
export function PlaylistEditor({ playlist, items, onChange, onDone, onDeleted }: { playlist: MediaItem; items: MediaItem[]; onChange: (c: MediaItem[]) => void; onDone: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [canMove, setCanMove] = useState(false);
  /** Glisser-déposer : élément saisi, position visée, décalage du doigt */
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number } | null>(null);
  const start = useRef<{ y: number; h: number } | null>(null);
  useEffect(() => {
    void canReorderPlaylist(playlist.id).then(setCanMove);
  }, [playlist.id]);

  const move = async (from: number, to: number) => {
    if (from === to || busy) return;
    setBusy(true);
    const order = [...items];
    const [m] = order.splice(from, 1);
    order.splice(to, 0, m);
    onChange(order);
    try {
      await movePlaylistItem(playlist.id, items, from, to);
      onChange(await getChildren(playlist.id));
    } catch (e) {
      toast((e as Error).message, 'err');
      onChange(items);
    } finally {
      setBusy(false);
    }
  };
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
      {items.map((c, i) => {
        // Pendant le glissement : l'élément suit le doigt, les autres s'écartent
        let shift = 0;
        if (drag && i !== drag.from && start.current) {
          if (drag.from < i && i <= drag.to) shift = -start.current.h;
          if (drag.to <= i && i < drag.from) shift = start.current.h;
        }
        const dragged = drag?.from === i;
        return (
          <div key={`${c.id}-${i}`} className={`track pl-row ${dragged ? 'dragging' : ''}`} style={{ cursor: 'default', transform: dragged ? `translateY(${drag!.dy}px)` : shift ? `translateY(${shift}px)` : undefined }}>
            {canMove && (
              <button
                className="pl-handle"
                aria-label={tr("Déplacer")}
                disabled={busy}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const row = e.currentTarget.closest('.pl-row') as HTMLElement;
                  start.current = { y: e.clientY, h: row.getBoundingClientRect().height };
                  setDrag({ from: i, to: i, dy: 0 });
                }}
                onPointerMove={(e) => {
                  if (!drag || !start.current) return;
                  const dy = e.clientY - start.current.y;
                  const to = Math.max(0, Math.min(items.length - 1, drag.from + Math.round(dy / start.current.h)));
                  setDrag({ ...drag, dy, to });
                }}
                onPointerUp={() => {
                  if (drag) void move(drag.from, drag.to);
                  setDrag(null);
                }}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  // Télécommande / clavier : haut et bas déplacent l'élément
                  if ((e.key === 'ArrowUp' && i > 0) || (e.key === 'ArrowDown' && i < items.length - 1)) {
                    e.preventDefault();
                    e.stopPropagation();
                    void move(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
                  }
                }}
              >
                <Icon name="menu" size={18} />
              </button>
            )}
            <div className="pl-thumb"><Img src={c.poster ?? c.thumb} fallback={<span />} /></div>
            <div className="b">
              <div className="t">{c.title}</div>
              <div className="a">{subLine(c)}</div>
            </div>
            <button className="icon-btn" disabled={busy} onClick={() => void remove(i)} aria-label={tr("Retirer de la playlist")}><Icon name="x" size={18} /></button>
          </div>
        );
      })}
    </div>
  );
}
