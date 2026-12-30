import { castAvailable, castItem, pageDeviceStore } from '../lib/cast';
import { showCastPicker } from './CastUi';
import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { createStore, useStore, removeHistory, isFavorite, favoritesStore } from '../lib/store';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { Extra } from './Extra';
import { playRandom } from '../lib/randomEpisode';
import { Img } from './Img';
import { isAudio, playFromStart, playItem } from '../lib/actions';
import { navigate, routes } from '../lib/router';
import { setFavorite, setWatched } from '../direct/engine';
import { enqueue } from '../player/audioStore';
import { subLine, typeLabel } from '../lib/format';
import { toast } from './toast';
import { Cast } from '../plugins';
import { autoPlaylistsStore, canDownload, canDownloadAll, downloadItem, toggleAutoPlaylist } from '../lib/downloadActions';
import { canUseDownloads, downloadOf, removeDownload } from '../lib/downloads';
import { alarmsAvailable } from '../lib/alarms';
import { canAir } from '../lib/homeTv';
import { tr } from '../i18n';
import { canAddToPlaylist, showAddToPlaylist } from './PlaylistSheet';
import { canEditPlaylists, canInstantMix, instantMix } from '../direct/engine';
import { playQueue } from '../player/audioStore';
import { showTogether, useCanTogether } from './Together';
import { currentProfileId, isKids, listProfiles, type Profile } from '../lib/profiles';
import { canWish, wish, wishKey, wishesStore } from '../lib/wishes';
import { kidTitles, setKidTitle } from '../lib/kidTitles';
import { canFix, showFix } from './FixItem';
import { hideChannels, liveStore, versionsOf } from '../lib/liveTv';
import { channelTo, remoteKeysAvailable } from '../lib/remoteKeys';
import { addToMulti, multiAvailable } from '../lib/multiview';
import { selectStore } from '../lib/selection';
import { canShare, showShare } from './ShareSheet';

const actionStore = createStore<MediaItem | null>('umh_action_tmp', null, false);
actionStore.set(null);

export function showActions(it: MediaItem): void {
  actionStore.set(it);
}

/** « Lire sur un autre appareil » : sélecteur commun (Chromecast, DLNA, FCast, Kodi, TV) */
function castFrom(it: MediaItem): void {
  if (it.type === 'comic') {
    // Une BD se montre page par page : le lecteur s'ouvre et envoie la page affichée
    showCastPicker({ item: it, only: 'devices', pick: async (d) => {
      if (d.kind === 'chromecast') await Cast.pick();
      pageDeviceStore.set(d);
      navigate(routes.read(it.id));
    } });
    return;
  }
  showCastPicker({ item: it, pick: (d) => castItem(it, d) });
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
  const wishes = useStore(wishesStore);
  const keptLists = useStore(autoPlaylistsStore);
  const hiddenChannels = useStore(liveStore, (l) => l.hidden);
  const [plEdit, setPlEdit] = useState(false);
  const [mix, setMix] = useState(false);
  const [fix, setFix] = useState(false);
  const [kids, setKids] = useState<Profile[]>([]);
  const together = useCanTogether(it?.provider ?? '-') && !isKids;
  useEffect(() => {
    setPlEdit(false);
    setMix(false);
    setFix(false);
    setKids(isKids || !it || !['movie', 'show', 'collection'].includes(it.type) ? [] : listProfiles().filter((p) => p.kids));
    if (it && !isKids) void canFix(it).then(setFix).catch(() => {});
    if (it) void canInstantMix(it).then(setMix);
    if (it && canAddToPlaylist(it)) void canEditPlaylists(it.provider).then(setPlEdit);
  }, [it]);
  if (!it) return null;
  const close = () => actionStore.set(null);
  const run = (f: () => void | Promise<void>) => () => {
    close();
    void Promise.resolve(f()).catch((e: Error) => toast(e.message, 'err'));
  };
  const playable = !it.isFolder && (it.type !== 'game' || !!it.extra?.playable) && !['show', 'season', 'artist', 'collection', 'playlist', 'podcast', 'folder', 'album'].includes(it.type);
  const fav = !!favs[it.id] || isFavorite(it.id);
  const shareable = playable && it.type !== 'photo' && it.type !== 'channel' && it.type !== 'comic' && it.type !== 'game';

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
        <SheetItem icon={<Icon name="play" />} label={it.type === 'game' ? tr("Jouer") : it.progress ? tr("Reprendre") : tr("Lire")} onClick={run(() => playItem(it))} />
      )}
      {playable && it.progress ? <SheetItem icon={<Icon name="replay" />} label={tr("Lire depuis le début")} onClick={run(() => playFromStart(it))} /> : null}
      {isAudio(it) && <SheetItem icon={<Icon name="queue" />} label={tr("Lire ensuite")} onClick={run(() => { enqueue([it], true); toast(tr("Ajouté juste après"), 'ok'); })} />}
      {isAudio(it) && <SheetItem icon={<Icon name="plus" />} label={tr("Ajouter à la file d'attente")} onClick={run(() => { enqueue([it]); toast(tr("Ajouté à la file"), 'ok'); })} />}
      <Extra>{['episode', 'show', 'season', 'book', 'podcast', 'movie'].includes(it.type) && <SheetItem icon={<Icon name="moon" />} label={tr("Histoire du soir")} onClick={run(() => navigate(`/sleep?ref=${encodeURIComponent(it.id)}`))} />}</Extra>
      <Extra>{canAir(it) && <SheetItem icon={<Icon name="tv" />} label={tr("Ajouter à une chaîne maison")} onClick={run(() => navigate(`/home-tv?add=${encodeURIComponent(it.id)}`))} />}</Extra>
      <Extra>{mix && <SheetItem icon={<Icon name="radio" />} label={tr("Lancer une radio")} onClick={run(() => startRadio(it))} />}</Extra>
      <Extra>{it.type !== 'folder' && it.type !== 'channel' && it.type !== 'photo' && <SheetItem icon={<Icon name="check-circle" />} label={tr("Sélectionner plusieurs titres")} onClick={run(() => selectStore.set([it]))} />}</Extra>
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
      {canWish(it) && (() => {
        const w = wishes.find((x) => x.key === wishKey(it));
        const mine = w?.by === currentProfileId;
        const on = mine || !!w?.votes.includes(currentProfileId);
        return <SheetItem icon={<Icon name={on ? 'heart-fill' : 'heart'} />} active={on} label={mine ? tr("Ne plus proposer à la famille") : on ? tr("Retirer ma voix (envies de la famille)") : w ? tr("Voter pour ce titre (envies de la famille)") : tr("Proposer à la famille")} onClick={run(() => {
          wish(it);
          if (!on) toast(w ? tr("Ta voix est comptée") : tr("Ajouté aux envies de la famille"), 'ok', { label: tr("Voir"), run: () => navigate('/wishes') });
        })} />;
      })()}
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
      <Extra>{it.type === 'channel' && multiAvailable() && <SheetItem icon={<Icon name="grid" />} label={tr("Ajouter à la mosaïque")} onClick={run(() => { addToMulti(it.id); navigate('/multi'); })} />}</Extra>
      <Extra>{it.type === 'channel' && !isKids && remoteKeysAvailable() && <SheetItem icon={<Icon name="remote" />} label={tr("Mettre sur un bouton de la télécommande")} onClick={run(() => navigate(`/buttons?title=${encodeURIComponent(it.title)}&to=${encodeURIComponent(channelTo(it.id))}`))} />}</Extra>
      {it.type === 'channel' && (hiddenChannels[it.id]
        ? <SheetItem icon={<Icon name="eye" />} label={tr("Afficher à nouveau la chaîne")} onClick={run(() => hideChannels([it], false))} />
        : <SheetItem icon={<Icon name="eye-off" />} label={tr("Masquer la chaîne")} onClick={run(() => {
            const all = versionsOf(it).map((id) => ({ id, title: it.title }));
            hideChannels(all);
            toast(tr("Chaîne masquée"), 'ok', { label: tr("Annuler"), run: () => hideChannels(all, false) });
          })} />)}
      {playable && it.type !== 'photo' && it.type !== 'game' && castAvailable() && <SheetItem icon={<Icon name="cast" />} label={tr("Lire sur un autre appareil")} onClick={run(() => castFrom(it))} />}
      {together && shareable && !isAudio(it) && <SheetItem icon={<Icon name="users" />} label={tr("Regarder à plusieurs")} onClick={run(() => showTogether({ item: it, source: it.provider }))} />}
      {downloadOf(it.id) ? (
        <SheetItem icon={<Icon name="trash" />} label={downloadOf(it.id)!.state === 'done' ? tr("Supprimer le téléchargement") : tr("Annuler le téléchargement")} onClick={run(async () => { await removeDownload(it.id); toast(tr("Téléchargement supprimé"), 'ok'); })} />
      ) : canDownload(it) || canDownloadAll(it) ? (
        <SheetItem icon={<Icon name="download" />} label={it.type === 'season' ? tr("Télécharger la saison") : canDownloadAll(it) ? tr("Tout télécharger") : tr("Télécharger")} onClick={run(() => downloadItem(it))} />
      ) : null}
      {(it.type === 'show' || (it.type === 'season' && it.seriesId)) && <SheetItem icon={<Icon name="shuffle" />} label={tr("Épisode au hasard")} onClick={run(() => playRandom(it.type === 'show' ? it.id : it.seriesId!))} />}
      {(it.type === 'collection' || it.type === 'season') && <Extra><SheetItem icon={<Icon name="clock" />} label={tr("Préparer un marathon")} onClick={run(() => navigate(`/marathon?ref=${encodeURIComponent(it.id)}`))} /></Extra>}
      {it.type === 'playlist' && canUseDownloads() && <SheetItem icon={<Icon name={keptLists[it.id] ? 'check-circle-fill' : 'refresh'} />} active={!!keptLists[it.id]} label={keptLists[it.id] ? tr("Ne plus garder à jour hors ligne") : tr("Garder hors ligne et à jour")} onClick={run(() => toggleAutoPlaylist(it))} />}
      <Extra>{alarmsAvailable() && !isKids && (it.extra?.radio || it.type === 'playlist') && <SheetItem icon={<Icon name="clock" />} label={tr("Me réveiller avec")} onClick={run(() => navigate(`/alarms?with=${encodeURIComponent(it.id)}`))} />}</Extra>
      {kids.map((k) => {
        const on = kidTitles(k.id).some((x) => x.id === it.id);
        return <SheetItem key={k.id} icon={<Icon name={on ? 'check-circle-fill' : 'shield'} />} label={on ? tr("Ne plus autoriser pour {0}", [k.name]) : tr("Autoriser pour {0}", [k.name])} onClick={run(() => { setKidTitle(k.id, it, !on); toast(on ? tr("Retiré du profil de {0}", [k.name]) : tr("{0} peut maintenant le regarder", [k.name]), 'ok'); })} />;
      })}
      <Extra>{!isKids && (it.type === 'movie' || it.type === 'show') && <SheetItem icon={<Icon name="link" />} label={tr("Carte des liens")} onClick={run(() => navigate(`/links?ref=${encodeURIComponent(it.id)}`))} />}</Extra>
      <Extra>{fix && <SheetItem icon={<Icon name="sliders" />} label={tr("Corriger la fiche")} onClick={run(() => showFix(it))} />}</Extra>
      {canShare(it) && <SheetItem icon={<Icon name="share" />} label={tr("Partager")} onClick={run(() => showShare(it))} />}
      {it.progress ? <SheetItem icon={<Icon name="x" />} label={tr("Retirer de « Reprendre »")} onClick={run(() => { removeHistory(it.id); toast(tr("Retiré"), 'ok'); })} /> : null}
    </Sheet>
  );
}
