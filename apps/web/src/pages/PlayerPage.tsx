import { useEffect, useState } from 'react';
import { splitRef, type MediaItem } from '@umh/types';
import { cachedItem, getItem, getStream, type StreamOpts } from '../direct/engine';
import { meterMobileVideo, mobileCap, onMobileData } from '../lib/travel';
import { pickAudio, showPrefsFor } from '../player/showPrefs';
import { getLocalProgress, settingsStore } from '../lib/store';
import { canRescue, elsewhere, markFailed } from '../lib/rescue';
import { toast } from '../ui/toast';
import { nativePlayerEnabled } from '../player/nativeVideo';
import { downloadOf, refreshDownloads } from '../lib/downloads';
import { back, navigate, routes } from '../lib/router';
import { Icon } from '../ui/icons';
import VideoPlayer from '../player/VideoPlayer';
import { audioCmd, audioStore } from '../player/audioStore';
import { useImageSrc } from '../lib/nativeImage';
import { tr } from '../i18n';
import { cinemaWanted, trailersBefore, type Trailer } from '../lib/cinema';
import { playExternal, useExternalFor } from '../player/external';

/** Bandes-annonces passées avant le film (mode cinéma) */
type Before = { list: Trailer[]; at: number };
type Loaded = { item: MediaItem; stream: Awaited<ReturnType<typeof getStream>>; opts: StreamOpts };

export default function PlayerPage({ refId, start, trailer, tv, mode }: { mode?: 'shuffle' | 'marathon'; refId: string; start: string | null; trailer?: boolean; /** Chaîne maison et rang dans sa grille */ tv?: { id: string; n: number } }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [before, setBefore] = useState<Before | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const cached = cachedItem(refId);
  const backdrop = useImageSrc(cached?.backdrop);

  useEffect(() => {
    let alive = true;
    let stopMeter: (() => void) | null = null;
    // Coupe la musique éventuelle
    if (audioStore.get().playing) audioCmd({ type: 'toggle' });
    (async () => {
      try {
        // Téléchargement fini pendant que l'app était fermée : son état n'est pas encore à jour
        if (downloadOf(refId) && downloadOf(refId)!.state !== 'done') await refreshDownloads().catch(() => {});
        const offline = downloadOf(refId)?.state === 'done';
        const external = useExternalFor(offline);
        const native = external || nativePlayerEnabled(refId, offline);
        const opts: StreamOpts = native ? { native: true } : {};
        // Mode voyage : qualité réduite sur les données mobiles (pas pour les fichiers téléchargés)
        const cap = mobileCap();
        const mobile = !offline && !external && (await onMobileData());
        if (mobile && cap) Object.assign(opts, { maxBitrate: cap, transcode: true });
        const [item, first] = await Promise.all([offline ? cachedItem(refId) : getItem(refId), getStream(refId, opts)]);
        let stream = first;
        if (!alive) return;
        // Fichiers du téléphone et serveurs sur le réseau local ne consomment pas de données mobiles
        const remote = /^https?:\/\//.test(stream.url ?? '') && !/^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(stream.url ?? '');
        if (mobile && remote) stopMeter = meterMobileVideo(cap || 8_000_000);
        const found = item ?? cached;
        if (!found) throw new Error(tr("Élément introuvable"));
        // Bande-annonce : jamais dans l'historique, la reprise ni « À suivre »
        const it = trailer || tv ? { ...found, extra: { ...found.extra, trailer: true, ...(tv ? { homeTv: tv } : {}) } } : mode ? { ...found, extra: { ...found.extra, chain: mode } } : found;
        if (stream.kind === 'remote') {
          navigate(routes.remote(splitRef(refId).instanceId, refId), true);
          return;
        }
        if (!stream.url) throw new Error(tr("Aucun flux disponible pour cet élément"));
        if (external && !stream.isLive) {
          // Lecteur externe (VLC, MX Player…) : la page attend son retour puis revient en arrière
          await playExternal(it, stream, start !== null && start !== '' ? Math.max(0, parseFloat(start) || 0) : undefined);
          if (alive) back();
          return;
        }
        // Lecteur web : la piste audio préférée pour cette série (ou l'audiodescription) se choisit côté serveur.
        // ExoPlayer, lui, change de piste instantanément (fait dans le lecteur).
        if (!native && !stream.isLive) {
          const pick = pickAudio(stream.audioTracks, showPrefsFor(it), settingsStore.get().preferAudioDescription);
          const idx = pick >= 0 ? parseInt(stream.audioTracks[pick].id, 10) : NaN;
          if (Number.isFinite(idx)) {
            const again = await getStream(refId, { ...opts, audioIndex: idx }).catch(() => null);
            if (again?.url) {
              stream = again;
              opts.audioIndex = idx;
            }
          }
        }
        if (!alive) return;
        if (!offline && !mobile && cinemaWanted(it, start, stream.startPosition)) {
          const list = await trailersBefore(it);
          if (!alive) return;
          setBefore({ list, at: 0 });
        }
        setData({ item: it, stream, opts });
      } catch (e) {
        if (!alive) return;
        const it = cachedItem(refId);
        if (it && !trailer && !tv && canRescue(it)) {
          // Serveur en panne avant même de commencer : le même titre ailleurs
          markFailed(refId);
          setSearching(true);
          const r = await elsewhere(it).catch(() => null);
          if (!alive) return;
          setSearching(false);
          if (r) {
            const h = getLocalProgress(refId);
            const at = start ?? (h && !h.watched ? String(Math.floor(h.position)) : '');
            toast(tr("{0} : lecture depuis {1}", [it.seriesTitle ?? it.title, r.source]), 'ok', undefined, 5000);
            navigate(routes.play(r.item.id, (at ? `&start=${at}` : '') + (mode ? `&mode=${mode}` : '')), true);
            return;
          }
        }
        setError((e as Error).message);
      }
    })();
    return () => {
      alive = false;
      stopMeter?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refId]);

  const exit = () => back();

  if (error)
    return (
      <div className="player">
        <div className="p-error">
          <div className="box">
            <Icon name="alert" size={40} />
            <h3>{tr("Lecture impossible")}</h3>
            <p>{error}</p>
            <button className="btn btn-glass btn-sm" autoFocus onClick={exit}>{tr("Retour")}</button>
          </div>
        </div>
      </div>
    );

  if (!data)
    return (
      <div className="player" style={{ display: 'grid', placeItems: 'center' }}>
        {backdrop && <img src={backdrop} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.25, filter: 'blur(8px)' }} />}
        <div style={{ position: 'relative', textAlign: 'center', color: '#fff' }}>
          <div className="spinner" style={{ width: 56, height: 56, margin: '0 auto 16px' }} />
          {cached && <div style={{ fontWeight: 700 }}>{cached.seriesTitle ?? cached.title}</div>}
          {searching && <p style={{ marginTop: 8 }}>{tr("Ce serveur ne répond pas : recherche sur les autres…")}</p>}
        </div>
        <button className="pbtn" style={{ position: 'absolute', top: 'calc(var(--safe-top) + 12px)', left: 12 }} onClick={exit} aria-label={tr("Retour")}>
          <Icon name="arrow-left" size={24} />
        </button>
      </div>
    );

  const ad = before?.list[before.at];
  if (before && ad) {
    const on = () => setBefore({ ...before, at: before.at + 1 });
    const last = before.at + 1 >= before.list.length;
    return (
      <VideoPlayer
        key={ad.item.id}
        item={ad.item}
        initial={ad.stream}
        initialOpts={ad.opts}
        startAt={0}
        onExit={exit}
        before={{ label: last ? tr("Passer au film") : tr("Bande-annonce suivante"), skip: on, movie: last ? undefined : () => setBefore({ ...before, at: before.list.length }) }}
      />
    );
  }
  const startAt = start !== null && start !== '' ? Math.max(0, parseFloat(start) || 0) : undefined;
  return <VideoPlayer item={data.item} initial={data.stream} initialOpts={data.opts} startAt={startAt} onExit={exit} />;
}
