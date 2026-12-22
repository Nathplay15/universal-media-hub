import { sendToTv } from '../lib/tvRemote';
import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { Capacitor } from '@capacitor/core';
import { createStore, useStore, useSettings, removeHistory, isFavorite, favoritesStore } from '../lib/store';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { Img } from './Img';
import { isAudio, playFromStart, playItem } from '../lib/actions';
import { navigate, routes } from '../lib/router';
import { getSources, getStream, sendToKodi, setFavorite, setWatched } from '../direct/engine';
import { enqueue } from '../player/audioStore';
import { subLine, typeLabel } from '../lib/format';
import { toast } from './toast';
import { Cast, castCancelled } from '../plugins';
import type { DirectSource } from '../direct/vault';
import { canDownload, canDownloadAll, downloadItem } from '../lib/downloadActions';
import { downloadOf, removeDownload } from '../lib/downloads';
import { tr } from '../i18n';
import { canAddToPlaylist, showAddToPlaylist } from './PlaylistSheet';
import { canEditPlaylists, canInstantMix, instantMix } from '../direct/engine';
import { playQueue } from '../player/audioStore';
import { showTogether, useCanTogether } from './Together';
import { isKids } from '../lib/profiles';
import { canShare, showShare } from './ShareSheet';

const actionStore = createStore<MediaItem | null>('umh_action_tmp', null, false);
actionStore.set(null);

export function showActions(it: MediaItem): void {
  actionStore.set(it);
}

/** Choix d'un appareil de lecture (Kodi, Chromecast) pour un média. */
export async function castTo(it: MediaItem, target: { kind: 'kodi'; source: DirectSource } | { kind: 'chromecast' }): Promise<void> {
  try {
    const st = await getStream(it.id);
    if (!st.url || st.url.startsWith('blob:') || /127\.0\.0\.1|localhost/.test(st.url)) throw new Error(tr("Ce média n'est pas accessible depuis un autre appareil"));
    if (target.kind === 'kodi') {
      await sendToKodi(target.source.id, st.url);
      toast(tr("Lecture lancée sur {0}", [target.source.name]), 'ok', { label: tr("Télécommande"), run: () => navigate(routes.remote(target.source.id)) });
    } else {
      await Cast.cast({ url: st.url, contentType: st.mimeType ?? (st.kind === 'hls' ? 'application/x-mpegURL' : 'video/mp4'), title: it.title });
      toast(tr("Envoyé au Chromecast"), 'ok');
    }
  } catch (e) {
    if (!castCancelled(e)) toast((e as Error).message, 'err');
  }
}

/** Radio : file de titres dans le même esprit (mix instantané du serveur) */
export async function startRadio(it: MediaItem): Promise<void> {
  toast(tr("Préparation de la radio…"), 'info');
  const items = await instantMix(it.id);
  if (!items.length) throw new Error(tr("Pas assez de titres similaires pour une radio"));
  playQueue(items, 0);
  toast(tr("Radio · {0}", [it.title]), 'ok');
}

export function ItemActionsHost() {
  const it = useStore(actionStore);
  const favs = useStore(favoritesStore);
  const tvAddr = useSettings().tvAddress;
  const [kodis, setKodis] = useState<DirectSource[]>([]);
  const [plEdit, setPlEdit] = useState(false);
  const [mix, setMix] = useState(false);
  const together = useCanTogether(it?.provider ?? '-') && !isKids;
  useEffect(() => {
    setPlEdit(false);
    setMix(false);
    if (it) void canInstantMix(it).then(setMix);
    if (it && canAddToPlaylist(it)) void canEditPlaylists(it.provider).then(setPlEdit);
    if (it) getSources().then((s) => setKodis(s.filter((x) => x.type === 'kodi' && x.enabled))).catch(() => {});
  }, [it]);
  if (!it) return null;
  const close = () => actionStore.set(null);
  const run = (f: () => void | Promise<void>) => () => {
    close();
    void Promise.resolve(f()).catch((e: Error) => toast(e.message, 'err'));
  };
  const playable = !it.isFolder && !['show', 'season', 'artist', 'collection', 'playlist', 'podcast', 'folder', 'album'].includes(it.type);
  const fav = !!favs[it.id] || isFavorite(it.id);
  const canCast = playable && it.type !== 'channel' && it.type !== 'comic';

  return (
    <Sheet onClose={close} label={it.title}>
      <div className="sheet-head">
        <Img src={it.poster ?? it.thumb} fallback={<div style={{ width: 48, height: 72, borderRadius: 9, background: 'var(--surface-3)' }} />} />
        <div style={{ minWidth: 0 }}>
          <div className="t">{it.type === 'episode' && it.seriesTitle ? it.seriesTitle : it.title}</div>
          <div className="s">{typeLabel(it.type)}{subLine(it) ? ` · ${subLine(it)}` : ''}</div>
        </div>
      </div>
      {playable && (
        <SheetItem icon={<Icon name="play" />} label={it.progress ? tr("Reprendre") : tr("Lire")} onClick={run(() => playItem(it))} />
      )}
      {playable && it.progress ? <SheetItem icon={<Icon name="replay" />} label={tr("Lire depuis le début")} onClick={run(() => playFromStart(it))} /> : null}
      {isAudio(it) && <SheetItem icon={<Icon name="queue" />} label={tr("Lire ensuite")} onClick={run(() => { enqueue([it], true); toast(tr("Ajouté juste après"), 'ok'); })} />}
      {isAudio(it) && <SheetItem icon={<Icon name="plus" />} label={tr("Ajouter à la file d'attente")} onClick={run(() => { enqueue([it]); toast(tr("Ajouté à la file"), 'ok'); })} />}
      {mix && <SheetItem icon={<Icon name="radio" />} label={tr("Lancer une radio")} onClick={run(() => startRadio(it))} />}
      {plEdit && <SheetItem icon={<Icon name="queue" />} label={tr("Ajouter à une playlist")} onClick={run(() => showAddToPlaylist(it))} />}
      {it.type !== 'folder' && <SheetItem icon={<Icon name="info" />} label={tr("Voir la fiche")} onClick={run(() => navigate(routes.item(it.id)))} />}
      {it.seriesId && <SheetItem icon={<Icon name="tv" />} label={tr("Aller à la série")} onClick={run(() => navigate(routes.item(it.seriesId!)))} />}
      {it.albumId && <SheetItem icon={<Icon name="disc" />} label={tr("Aller à l'album")} onClick={run(() => navigate(routes.item(it.albumId!)))} />}
      <SheetItem
        icon={<Icon name={fav ? 'bookmark-fill' : 'bookmark'} />}
        label={fav ? tr("Retirer de Ma liste") : tr("Ajouter à Ma liste")}
        onClick={run(async () => {
          await setFavorite(it, !fav);
          toast(fav ? tr("Retiré de Ma liste") : tr("Ajouté à Ma liste"), 'ok');
        })}
      />
      {['movie', 'episode', 'show', 'season', 'video'].includes(it.type) && (
        <SheetItem
          icon={<Icon name={it.watched ? 'eye-off' : 'check-circle'} />}
          label={it.watched ? tr("Marquer comme non vu") : tr("Marquer comme vu")}
          onClick={run(async () => {
            await setWatched(it, !it.watched);
            toast(it.watched ? tr("Marqué comme non vu") : tr("Marqué comme vu"), 'ok');
          })}
        />
      )}
      {canCast && kodis.map((k) => <SheetItem key={k.id} icon={<Icon name="tv" />} label={tr("Lire sur {0}", [k.name])} onClick={run(() => castTo(it, { kind: 'kodi', source: k }))} />)}
      {canCast && tvAddr && !isAudio(it) && <SheetItem icon={<Icon name="tv" />} label={tr("Lire sur la TV")} onClick={run(async () => { await sendToTv(it); toast(tr("Envoyé à la TV"), 'ok'); })} />}
      {canCast && Capacitor.isNativePlatform() && <SheetItem icon={<Icon name="cast" />} label={tr("Caster (Chromecast)")} onClick={run(() => castTo(it, { kind: 'chromecast' }))} />}
      {together && canCast && !isAudio(it) && <SheetItem icon={<Icon name="users" />} label={tr("Regarder à plusieurs")} onClick={run(() => showTogether({ item: it, source: it.provider }))} />}
      {downloadOf(it.id) ? (
        <SheetItem icon={<Icon name="trash" />} label={downloadOf(it.id)!.state === 'done' ? tr("Supprimer le téléchargement") : tr("Annuler le téléchargement")} onClick={run(async () => { await removeDownload(it.id); toast(tr("Téléchargement supprimé"), 'ok'); })} />
      ) : canDownload(it) || canDownloadAll(it) ? (
        <SheetItem icon={<Icon name="download" />} label={it.type === 'season' ? tr("Télécharger la saison") : canDownloadAll(it) ? tr("Tout télécharger") : tr("Télécharger")} onClick={run(() => downloadItem(it))} />
      ) : null}
      {canShare(it) && <SheetItem icon={<Icon name="share" />} label={tr("Partager")} onClick={run(() => showShare(it))} />}
      {it.progress ? <SheetItem icon={<Icon name="x" />} label={tr("Retirer de « Reprendre »")} onClick={run(() => { removeHistory(it.id); toast(tr("Retiré"), 'ok'); })} /> : null}
    </Sheet>
  );
}
