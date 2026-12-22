import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { splitRef } from '@umh/types';
import { getChildren, getItem } from '../direct/engine';
import { navigate, routes } from '../lib/router';
import { playItem, isAudio } from '../lib/actions';
import { TopBar } from '../ui/Layout';
import { ListRow } from '../ui/ListRow';
import { Card, shapeFor } from '../ui/Card';
import { Icon } from '../ui/icons';
import { SkeletonList } from '../ui/Skeleton';
import { Empty, Notice } from '../ui/Empty';
import { useApp } from '../App';
import { notePhotos, openPhoto } from '../lib/photos';
import { playQueue } from '../player/audioStore';
import { tr } from '../i18n';

/** Vue « dossier » générique : fil d'Ariane, recherche locale, tri, grille ou liste. */
export function FolderView({ title, load, rootRef, currentPath }: { title: string; load: () => Promise<MediaItem[]>; rootRef?: string; currentPath?: string }) {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const { sources } = useApp();

  useEffect(() => {
    setItems(null);
    setError(null);
    load()
      .then((r) => {
        setItems(r);
        notePhotos(r);
        if (r.filter((i) => !i.isFolder && i.poster).length > r.length / 2) setView('grid');
      })
      .catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, rootRef, currentPath]);

  const filtered = useMemo(() => (items ?? []).filter((i) => !q || i.title.toLowerCase().includes(q.toLowerCase())), [items, q]);
  const playable = filtered.filter((i) => !i.isFolder && i.extra?.playable !== false && i.type !== 'photo');
  const photo = filtered.find((i) => i.type === 'photo');
  const audioOnly = playable.length > 0 && playable.every(isAudio);

  // Fil d'Ariane à partir du chemin
  const crumbs = useMemo(() => {
    if (!rootRef || currentPath === undefined) return [];
    const { instanceId } = splitRef(rootRef);
    const src = sources.find((s) => s.id === instanceId);
    const parts = currentPath.split('/').filter(Boolean);
    const out = [{ label: src?.name ?? tr("Racine"), ref: `${instanceId}:${encodeURIComponent('/')}` }];
    let acc = '';
    for (const p of parts) {
      acc += `/${p}`;
      out.push({ label: p, ref: `${instanceId}:${encodeURIComponent(`${acc}/`)}` });
    }
    return out;
  }, [rootRef, currentPath, sources]);

  return (
    <div>
      <TopBar back title={title} right={<button className="icon-btn" onClick={() => setView(view === 'list' ? 'grid' : 'list')} aria-label={tr("Affichage")}><Icon name={view === 'list' ? 'grid' : 'list'} size={20} /></button>} />
      <h1 className="page-title" style={{ wordBreak: 'break-word' }}>{title}</h1>
      {crumbs.length > 1 && (
        <div className="crumbs">
          {crumbs.map((c, i) => (
            <span key={c.ref} style={{ display: 'contents' }}>
              {i > 0 && <Icon name="chevron-right" size={14} />}
              <button onClick={() => i < crumbs.length - 1 && navigate(routes.browse(c.ref), false)}>{c.label}</button>
            </span>
          ))}
        </div>
      )}
      {items && items.length > 8 && (
        <div className="searchbar" style={{ margin: '8px var(--pad) 4px', height: 44 }}>
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filtrer ce dossier…")} />
        </div>
      )}
      {photo && <div className="toolbar"><button className="btn btn-sm btn-accent" onClick={() => { notePhotos(filtered); openPhoto(photo.id, true); }}><Icon name="play" size={16} /> {tr("Diaporama")}</button></div>}
      {playable.length > 1 && (
        <div className="toolbar">
          <button className="btn btn-sm btn-accent" onClick={() => (audioOnly ? playQueue(playable, 0) : playItem(playable[0], playable))}>
            <Icon name="play" size={16} /> {tr("Tout lire (")}{playable.length})
          </button>
          {audioOnly && (
            <button className="btn btn-sm btn-soft" onClick={() => playQueue([...playable].sort(() => Math.random() - 0.5), 0)}>
              <Icon name="shuffle" size={16} /> {tr("Aléatoire")}
            </button>
          )}
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      {!items && !error && <SkeletonList />}
      {items && filtered.length === 0 && <Empty icon="folder" title={q ? tr("Aucun résultat") : tr("Dossier vide")} text={q ? undefined : tr("Aucun fichier vidéo ou audio ici.")} />}
      {items && view === 'list' && (
        <div className="list">
          {filtered.map((it) => (
            <ListRow key={it.id} it={it} onPress={it.isFolder ? () => navigate(routes.browse(it.id)) : undefined} />
          ))}
        </div>
      )}
      {items && view === 'grid' && (
        <div className="grid">
          {filtered.map((it) => (
            <Card key={it.id} it={it} shape={it.isFolder ? 'poster' : shapeFor(it)} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function BrowsePage({ refId }: { refId: string }) {
  const [item, setItem] = useState<MediaItem | null>(null);
  useEffect(() => {
    getItem(refId).then(setItem).catch(() => {});
  }, [refId]);
  const path = typeof item?.extra?.path === 'string' ? (item.extra.path as string) : (() => {
    try {
      const l = decodeURIComponent(splitRef(refId).localId);
      return l.startsWith('/') ? l : undefined;
    } catch {
      return undefined;
    }
  })();
  const title = item?.title ?? path?.replace(/\/+$/, '').split('/').pop() ?? tr("Dossier");
  return <FolderView title={title || tr("Racine")} load={() => getChildren(refId)} rootRef={refId} currentPath={path} />;
}
