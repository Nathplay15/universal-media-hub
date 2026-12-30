import { useEffect, useState } from 'react';
import { splitRef, type MediaItem } from '@umh/types';
import { canEditPlaylists, setFavorite, setWatched } from '../direct/engine';
import { canDownload, canDownloadAll, downloadItem } from '../lib/downloadActions';
import { downloadOf, removeDownload } from '../lib/downloads';
import { useBackClose } from '../lib/backClose';
import { forEachItem, selectStore, WATCHABLE } from '../lib/selection';
import { isFavorite, useStore } from '../lib/store';
import { isAudio } from '../lib/actions';
import { canAddToPlaylist, showAddToPlaylist } from './PlaylistSheet';
import { canMarathon, marathonDraft } from '../lib/marathon';
import { navigate } from '../lib/router';
import { Icon } from './icons';
import { toast } from './toast';
import { tr } from '../i18n';

const sound = (it: MediaItem) => it.type === 'album' || it.type === 'track' || isAudio(it);

/** Barre d'actions de la sélection multiple. `page` change avec la page : la sélection s'arrête là. */
export function SelectBar({ page }: { page: string }) {
  const list = useStore(selectStore);
  return list && <Bar key={page} list={list} />;
}

function Bar({ list }: { list: MediaItem[] }) {
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState(false);
  const close = () => selectStore.set(null);
  useBackClose(true, close);
  useEffect(() => {
    // Télécommande : à la fin, on revient sur le dernier titre choisi
    let from: HTMLElement | null = null;
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.select-bar')) from = t;
    };
    document.addEventListener('focusin', onFocus);
    from = document.activeElement as HTMLElement | null;
    return () => {
      document.removeEventListener('focusin', onFocus);
      close();
      window.setTimeout(() => {
        if (document.body.classList.contains('tv-nav') && document.activeElement === document.body && from?.isConnected) from.focus({ preventScroll: true });
      }, 0);
    };
  }, []);
  const videos = list.filter((i) => WATCHABLE.has(i.type));
  const seen = videos.length > 0 && videos.every((i) => i.watched);
  const kept = list.filter((i) => downloadOf(i.id));
  const wanted = list.filter((i) => !downloadOf(i.id) && (canDownload(i) || canDownloadAll(i)));
  const liked = list.length > 0 && list.every((i) => isFavorite(i.id));
  // Une playlist vit sur un seul serveur, et ne mélange pas musique et vidéo
  const provider = list[0] && splitRef(list[0].id).instanceId;
  const same = !!provider && list.every((i) => splitRef(i.id).instanceId === provider && canAddToPlaylist(i) && sound(i) === sound(list[0]));
  useEffect(() => {
    let off = false;
    setLists(false);
    if (same) void canEditPlaylists(provider).then((ok) => !off && setLists(ok)).catch(() => {});
    return () => {
      off = true;
    };
  }, [same, provider]);
  const run = async (items: MediaItem[], f: (it: MediaItem) => Promise<unknown>, done: string) => {
    setBusy(true);
    const failed = await forEachItem(items, f);
    if (failed) toast(tr("{0} titre(s) sur {1} en échec", [failed, items.length]), 'err');
    else toast(done, 'ok');
    close();
  };
  const act = (icon: string, label: string, onClick: () => void, on = true) => on && (
    <button className="sel-act" disabled={busy || !list.length} onClick={onClick}><Icon name={icon} size={21} /><span>{label}</span></button>
  );
  return (
    <div className="select-bar" role="toolbar" aria-label={tr("Sélection")}>
      <div className="n">{busy ? <div className="spinner sm" /> : null}<b>{tr("{0} choisi(s)", [list.length])}</b>{document.body.classList.contains('tv-nav') && <span className="h">{tr("Appui long sur OK : actions")}</span>}</div>
      <div className="a">
        {act(seen ? 'eye-off' : 'check-circle', seen ? tr("Non vu") : tr("Vu"), () => void run(videos, (i) => setWatched(i, !seen), seen ? tr("Marqué comme non vu") : tr("Marqué comme vu")), videos.length > 0)}
        {act(liked ? 'bookmark-fill' : 'bookmark', tr("Ma liste"), () => void run(list, (i) => setFavorite(i, !liked), liked ? tr("Retiré de Ma liste") : tr("Ajouté à Ma liste")))}
        {act('clock', tr("Marathon"), () => { marathonDraft.list = videos.filter(canMarathon); marathonDraft.title = ''; close(); navigate('/marathon'); }, videos.filter(canMarathon).length > 1)}
        {act('queue', tr("Playlist"), () => { const l = list; close(); showAddToPlaylist(l); }, lists)}
        {act('download', tr("Télécharger"), () => { const l = wanted; close(); void downloadItem(l); }, wanted.length > 0)}
        {act('trash', tr("Effacer d'ici"), () => { if (window.confirm(tr("Supprimer {0} téléchargement(s) de cet appareil ?", [kept.length]))) void run(kept, (i) => removeDownload(i.id), tr("Téléchargements supprimés")); }, kept.length > 0)}
        <button className="sel-act" onClick={close}><Icon name="x" size={21} /><span>{tr("Fermer")}</span></button>
      </div>
    </div>
  );
}
