import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { splitRef } from '@umh/types';
import { createStore, useStore } from '../lib/store';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { addToPlaylist, editablePlaylists, getChildren } from '../direct/engine';
import type { PlaylistRef } from '../direct/types';
import { isAudio } from '../lib/actions';
import { navigate, routes } from '../lib/router';
import { tr } from '../i18n';

const target = createStore<MediaItem[] | null>('umh_pl_tmp', null, false);
target.set(null);

/** Types qu'on peut mettre dans une playlist (les conteneurs sont développés en leurs pistes ou épisodes) */
const ADDABLE = ['track', 'movie', 'episode', 'video', 'album', 'season'];
export const canAddToPlaylist = (it: MediaItem) => ADDABLE.includes(it.type);

export function showAddToPlaylist(it: MediaItem | MediaItem[]): void {
  target.set(Array.isArray(it) ? it : [it]);
}

async function expand(it: MediaItem): Promise<string[]> {
  if (it.type === 'album' || it.type === 'season') return (await getChildren(it.id)).filter((c) => !c.isFolder).map((c) => c.id);
  return [it.id];
}

export function PlaylistSheetHost() {
  const all = useStore(target);
  const it = all?.[0];
  const [lists, setLists] = useState<PlaylistRef[] | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const kind: 'audio' | 'video' = it && (it.type === 'album' || it.type === 'track' || isAudio(it)) ? 'audio' : 'video';
  useEffect(() => {
    setLists(null);
    setCreating(false);
    setName('');
    if (!it) return;
    editablePlaylists(splitRef(it.id).instanceId)
      .then((l) => setLists(l.filter((p) => !p.kind || p.kind === kind)))
      .catch((e: Error) => {
        toast(e.message, 'err');
        setLists([]);
      });
  }, [it, kind]);
  if (!it || !all) return null;
  const close = () => target.set(null);
  const add = async (pl: PlaylistRef | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const ids = (await Promise.all(all.map(expand))).flat();
      if (!ids.length) throw new Error(tr("Rien à ajouter"));
      const title = pl?.title ?? (name.trim() || tr("Nouvelle playlist"));
      const ref = await addToPlaylist(pl?.id ?? null, ids, title, kind);
      close();
      toast(tr("Ajouté à « {0} »", [title]), 'ok', ref.endsWith(':') ? undefined : { label: tr("Ouvrir"), run: () => navigate(routes.item(ref)) });
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={close} label={tr("Ajouter à une playlist")}>
      <div className="sheet-head" style={{ display: 'block' }}>
        <div className="t">{tr("Ajouter à une playlist")}</div>
        <div className="s" style={{ color: 'var(--text-2)', fontSize: '.86rem', marginTop: 2 }}>{all.length > 1 ? tr("{0} titres", [all.length]) : it.title}</div>
      </div>
      {creating ? (
        <form
          style={{ display: 'flex', gap: 8, padding: '6px 20px 12px' }}
          onSubmit={(e) => {
            e.preventDefault();
            void add(null);
          }}
        >
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Nom de la playlist")} aria-label={tr("Nom de la playlist")} style={{ flex: 1 }} />
          <button className="btn btn-accent" type="submit" disabled={busy || !name.trim()}>{tr("Créer")}</button>
        </form>
      ) : (
        <SheetItem icon={<Icon name="plus" />} label={tr("Nouvelle playlist")} onClick={() => setCreating(true)} />
      )}
      {lists === null ? (
        <div style={{ padding: '14px 20px', color: 'var(--text-3)' }}>{tr("Chargement…")}</div>
      ) : (
        lists.map((p) => <SheetItem key={p.id} icon={<Icon name="queue" />} label={p.title} right={p.count !== undefined ? String(p.count) : undefined} onClick={() => void add(p)} />)
      )}
    </Sheet>
  );
}
