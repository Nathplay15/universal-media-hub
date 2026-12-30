import { Extra } from '../ui/Extra';
import { playRandom } from '../lib/randomEpisode';
import { openExternal } from '../lib/external';
import { useEffect, useMemo, useState } from 'react';
import { Sheet, SheetItem } from '../ui/Sheet';
import type { MediaItem } from '@umh/types';
import { cachedItem, canEditPlaylists, getChildren, getItem, localTrailer, related, setFavorite, setWatched } from '../direct/engine';
import { PlaylistEditor } from '../ui/PlaylistEditor';
import { favoritesStore, useStore, watchedStore } from '../lib/store';
import { endsAt, epCode, fmtDuration, fmtRemaining, initials, typeLabel } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { isAudio, playFromStart, playItem } from '../lib/actions';
import { TopBar } from '../ui/Layout';
import { Img } from '../ui/Img';
import { Icon } from '../ui/icons';
import { Row, Section } from '../ui/Row';
import { Card, Picked, shapeFor, usePress } from '../ui/Card';
import { HiddenText, useSpoiler } from '../ui/Spoiler';
import { showActions } from '../ui/ItemActions';
import { toast } from '../ui/toast';
import { Notice } from '../ui/Empty';
import { SkeletonList } from '../ui/Skeleton';
import { Tracks } from '../ui/Tracks';
import { playQueue } from '../player/audioStore';
import { downloadsStore, refreshDownloads } from '../lib/downloads';
import { autoPodcastsStore, autoSeriesStore, canDownload, canDownloadAll, downloadItem, setAutoSeries, toggleAutoPodcast } from '../lib/downloadActions';
import { canUseDownloads } from '../lib/downloads';
import { TmdbExtras } from '../ui/TmdbExtras';
import { tr } from '../i18n';
import { MomentsRow } from '../ui/MomentsRow';
import { MyRating } from '../ui/MyRating';
import { SagaMissing } from '../ui/SagaMissing';
import { usePosterColors } from '../lib/posterColor';
import { episodeKinds, type EpisodeKind } from '../lib/anime';
import { isKids } from '../lib/profiles';
import { PersonalNote } from '../ui/NoteEditor';
import { SeasonRecapButton } from '../ui/SeasonRecap';
import { WhereWasButton } from '../ui/WhereWas';
import { Versions } from '../ui/Versions';
import { Warnings } from '../ui/Warnings';
import { omdbRatings, type OmdbRatings } from '../lib/omdb';

function Episode({ ep, onPlay, kind }: { ep: MediaItem; onPlay: () => void; kind?: EpisodeKind }) {
  const press = usePress(ep, onPlay);
  const spoiler = useSpoiler(ep);
  const watched = useStore(watchedStore, (w) => w[ep.id]) ?? ep.watched;
  const p = ep.progress && ep.progress < 0.98 ? ep.progress : undefined;
  return (
    <button className="episode" {...press}>
      <div className={`episode-thumb ${spoiler ? 'spoiler-img' : ''}`}>
        <Picked it={ep} />
        <Img src={ep.thumb ?? ep.poster} fallback={<div className="card-fallback"><Icon name="tv" size={26} /></div>} />
        <div className="ep-play"><Icon name="play" size={30} /></div>
        {p !== undefined && <div className="card-progress"><div style={{ width: `${p * 100}%` }} /></div>}
      </div>
      <div className="episode-body">
        <div className="episode-num">
          {ep.episodeNumber !== undefined ? tr("ÉPISODE {0}", [ep.episodeNumber]) : typeLabel(ep.type).toUpperCase()}
          {ep.duration ? <span style={{ fontWeight: 600 }}>· {fmtDuration(ep.duration)}</span> : null}
          {kind && <span className="tag filler">{kind === 'filler' ? tr("Hors histoire") : tr("Récapitulatif")}</span>}
          {watched && <Icon name="check-circle" size={15} className="check" />}
        </div>
        <div className="episode-title">{ep.title}</div>
        {ep.overview && <div className="episode-ov">{spoiler ? <HiddenText /> : ep.overview}</div>}
      </div>
    </button>
  );
}

/** Sans image de la série, le fond d'un épisode montre l'épisode lui-même */
function SpoilerVeil({ it }: { it: MediaItem }) {
  return useSpoiler(it) && !it.backdrop ? <div className="spoiler-veil" /> : null;
}

/** Résumé d'une fiche ; caché derrière un appui pour un épisode pas encore vu */
function Resume({ it, children }: { it: MediaItem; children: React.ReactNode }) {
  return useSpoiler(it) ? <HiddenText button>{children}</HiddenText> : <>{children}</>;
}

export default function ItemPage({ refId }: { refId: string }) {
  const [item, setItem] = useState<MediaItem | null>(() => cachedItem(refId) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [children, setChildren] = useState<MediaItem[] | null>(null);
  const [season, setSeason] = useState<string | null>(null);
  const [episodes, setEpisodes] = useState<MediaItem[] | null>(null);
  const [similar, setSimilar] = useState<MediaItem[]>([]);
  const dl = useStore(downloadsStore, (d) => d[refId]);
  const downloads = useStore(downloadsStore);
  const autoDl = useStore(autoPodcastsStore, (d) => !!d[refId]);
  const autoSeries = useStore(autoSeriesStore, (d) => d[refId]?.count ?? 0);
  const [autoSheet, setAutoSheet] = useState(false);
  const [plEditable, setPlEditable] = useState(false);
  const [editing, setEditing] = useState(false);
  const dlActive = !!dl && dl.state !== 'done' && dl.state !== 'failed';
  useEffect(() => {
    if (!dlActive) return;
    const id = window.setInterval(() => void refreshDownloads(), 2000);
    return () => window.clearInterval(id);
  }, [dlActive]);
  const [expanded, setExpanded] = useState(false);
  const [omdb, setOmdb] = useState<OmdbRatings | null>(null);
  // Notes IMDb / Rotten Tomatoes (clé OMDb personnelle), dès que l'identifiant IMDb est connu
  const omdbKey = item ? `${item.id}|${String(item.extra?.imdbId ?? '')}` : '';
  useEffect(() => {
    setOmdb(null);
    if (!item) return;
    let off = false;
    void omdbRatings(item).then((r) => !off && setOmdb(r));
    return () => {
      off = true;
    };
  }, [omdbKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const colors = usePosterColors(item?.poster ?? item?.thumb);
  // Fiche corrigée sur le serveur : relue
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent).detail === refId && void getItem(refId).then((x) => x && setItem(x));
    window.addEventListener('umh-item-fixed', on);
    return () => window.removeEventListener('umh-item-fixed', on);
  }, [refId]);
  const favs = useStore(favoritesStore);
  const watchedMap = useStore(watchedStore);

  useEffect(() => {
    getItem(refId)
      .then((it) => {
        if (it) setItem(it);
        else if (!cachedItem(refId)) setError(tr("Élément introuvable"));
      })
      .catch((e: Error) => setError(e.message));
    related(refId).then(setSimilar).catch(() => {});
  }, [refId]);

  const kind = item?.type;
  useEffect(() => {
    setEditing(false);
    setPlEditable(false);
    if (kind === 'playlist') void canEditPlaylists(item!.provider).then(setPlEditable);
  }, [refId, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!kind || ['movie', 'episode', 'track', 'channel', 'video'].includes(kind)) return;
    getChildren(refId)
      .then((c) => {
        // Collections : ordre chronologique (sagas)
        if (kind === 'collection' && c.every((x) => x.type !== 'folder')) c = [...c].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
        setChildren(c);
        if (kind === 'show' && c.length) {
          const firstUnwatched = c.find((s) => !s.watched && (s.seasonNumber ?? 1) > 0) ?? c.find((s) => (s.seasonNumber ?? 0) > 0) ?? c[0];
          setSeason(firstUnwatched.id);
        }
      })
      .catch(() => setChildren([]));
  }, [refId, kind]);

  useEffect(() => {
    if (!season) return;
    setEpisodes(null);
    getChildren(season).then(setEpisodes).catch(() => setEpisodes([]));
  }, [season]);

  // Animés : épisodes hors de l'histoire
  const [kinds, setKinds] = useState<Record<string, EpisodeKind>>({});
  useEffect(() => {
    setKinds({});
    if (item?.type !== 'show' || !episodes?.length) return;
    let off = false;
    void episodeKinds(item, episodes).then((k) => !off && setKinds(k)).catch(() => {});
    return () => {
      off = true;
    };
  }, [episodes, item?.type, item?.genres]); // eslint-disable-line react-hooks/exhaustive-deps

  const decorated = useMemo(() => {
    if (!item) return null;
    const w = watchedMap[item.id];
    return { ...item, watched: w ?? item.watched, favorite: !!favs[item.id] || item.favorite };
  }, [item, favs, watchedMap]);

  if (error && !item) {
    return (
      <div>
        <TopBar back title={tr("Fiche")} />
        <Notice>{error}</Notice>
      </div>
    );
  }
  if (!decorated) {
    return (
      <div>
        <TopBar back overlay />
        <div className="detail-backdrop skeleton" style={{ borderRadius: 0 }} />
        <SkeletonList count={4} />
      </div>
    );
  }

  const it = decorated;
  const eps = kind === 'season' ? children : episodes;
  const isContainer = ['show', 'season', 'album', 'artist', 'collection', 'playlist', 'podcast', 'folder'].includes(it.type);
  const trackLike = ['album', 'playlist', 'podcast'].includes(it.type) && children?.length && children.every((c) => c.type === 'track' || isAudio(c));
  const nextEp = (eps ?? []).find((e) => !e.watched) ?? eps?.[0];
  const resume = it.progress && it.progress > 0.01 && it.progress < 0.97;
  const squareArt = ['album', 'track', 'book', 'podcast', 'playlist', 'artist', 'channel'].includes(it.type);
  const director = it.people?.filter((p) => p.role === tr("Réalisation")).map((p) => p.name);
  const cast = it.people?.filter((p) => p.role !== tr("Réalisation") && p.role !== tr("Scénario")) ?? [];

  const comics = !!children?.length && children.every((c) => c.type === 'comic');
  const nextComic = comics ? children!.find((c) => !c.watched) ?? children![0] : undefined;
  const primary = () => {
    if (nextComic) return navigate(routes.read(nextComic.id));
    if (it.type === 'show' || it.type === 'season') {
      if (nextEp) void playItem(nextEp, eps ?? undefined);
      return;
    }
    if (trackLike && children) return playQueue(children, 0);
    void playItem(it);
  };
  const primaryLabel = it.type === 'show' || it.type === 'season'
    ? nextEp ? `${nextEp.progress ? tr("Reprendre") : tr("Lire")} ${epCode(nextEp) || nextEp.title}` : tr("Lire")
    : nextComic ? `${nextComic.progress ? tr("Continuer") : tr("Lire")} · ${nextComic.title}` : it.type === 'game' ? tr("Jouer") : it.type === 'comic' ? (resume ? tr("Continuer la lecture") : tr("Lire")) : trackLike ? tr("Tout lire") : resume ? tr("Reprendre") : tr("Lecture");

  const toggleFav = async () => {
    try {
      await setFavorite(it, !it.favorite);
      toast(it.favorite ? tr("Retiré de Ma liste") : tr("Ajouté à Ma liste"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  const toggleWatched = async () => {
    try {
      await setWatched(it, !it.watched);
      setItem({ ...it, watched: !it.watched, progress: undefined });
      toast(it.watched ? tr("Marqué non vu") : tr("Marqué comme vu"), 'ok');
    } catch (e) {
      toast(tr("Enregistré localement ({0})", [(e as Error).message]), 'info');
    }
  };

  // Sagas : films et séries d'une collection dans l'ordre de sortie, avec progression
  const saga = (() => {
    if (it.type !== 'collection' || !children) return null;
    const vids = children.filter((c) => c.type === 'movie' || c.type === 'show' || c.type === 'video');
    if (vids.length < 2) return null;
    const isSeen = (c: MediaItem) => watchedMap[c.id] ?? c.watched ?? false;
    const seen = vids.filter(isSeen).length;
    const next = vids.find((c) => !isSeen(c));
    return { seen, total: vids.length, next };
  })();

  const showPlay = comics || (it.type !== 'game' || !!it.extra?.playable) && (!['artist', 'collection', 'folder'].includes(it.type) && !(isContainer && !trackLike && it.type !== 'show' && it.type !== 'season'));

  return (
    <div className="detail" style={colors}>
      <TopBar back overlay title={it.title} right={<button className="icon-btn glass" onClick={() => showActions(it)} aria-label={tr("Plus d'actions")}><Icon name="more-v" size={20} /></button>} />
      {/* Sans image de fond (albums, livres…), la pochette floutée sert d'ambiance */}
      <div className={`detail-backdrop ${!it.backdrop && !it.thumb ? 'from-poster' : ''}`}>
        <SpoilerVeil it={it} />
        <Img src={it.backdrop ?? it.thumb ?? it.poster} eager />
      </div>
      <div className="detail-head">
        <div className={`detail-poster ${squareArt ? 'square' : ''}`}>
          <Img src={it.poster ?? it.thumb} fallback={<div className="card-fallback"><Icon name={it.type === 'game' ? 'gamepad' : 'film'} size={30} /></div>} />
        </div>
        <div className="detail-titles">
          {it.type === 'episode' && it.seriesTitle && (
            <button className="detail-kicker" onClick={() => it.seriesId && navigate(routes.item(it.seriesId))}>
              {it.seriesTitle} · {epCode(it)} {it.seriesId && <Icon name="chevron-right" size={13} />}
            </button>
          )}
          {(it.type === 'album' || it.type === 'track') && it.artist && <span className="detail-kicker">{it.artist}</span>}
          {it.logo && it.type !== 'episode' ? <Img className="detail-logo" src={it.logo} alt={it.title} fallback={<h1 className="detail-title">{it.title}</h1>} /> : <h1 className="detail-title">{it.title}</h1>}
          {it.originalTitle && <div className="detail-orig">{it.originalTitle}</div>}
          <div className="meta-line">
            {it.type === 'game' && it.extra?.console ? <span className="tag solid">{String(it.extra.console)}</span> : null}
            {it.rating ? <span className="star"><Icon name="star" size={14} />{it.rating.toFixed(1)}</span> : null}
            {omdb?.imdb && <span className="ext-rating imdb" title={omdb.imdbVotes ? tr("{0} votes", [omdb.imdbVotes]) : undefined}><b>IMDb</b> {omdb.imdb}</span>}
            {omdb?.rt && <span className="ext-rating rt"><b>🍅</b> {omdb.rt}</span>}
            {omdb?.meta && <span className="ext-rating meta"><b>MC</b> {omdb.meta}</span>}
            {it.year ? <span>{it.year}</span> : null}
            {it.duration ? <span>{fmtDuration(it.duration)}</span> : null}
            {it.officialRating ? <span className="tag">{it.officialRating}</span> : null}
            {it.mediaInfo?.resolution ? <span className="tag solid">{it.mediaInfo.resolution}</span> : null}
            {it.mediaInfo?.hdr ? <span className="tag">HDR</span> : null}
            {it.mediaInfo?.channels && it.mediaInfo.channels > 2 ? <span className="tag">{it.mediaInfo.channels === 6 ? '5.1' : it.mediaInfo.channels === 8 ? '7.1' : `${it.mediaInfo.channels}ch`}</span> : null}
            {it.childCount && isContainer ? <span>{it.type === 'show' ? tr("{0} saison{1}", [it.childCount, it.childCount > 1 ? 's' : '']) : <>{it.childCount} {it.type === 'album' || (it.type === 'playlist' && trackLike) ? tr("titres") : tr("éléments")}</>}</span> : null}
            {it.duration && !isContainer && it.type !== 'track' ? <span className="muted">{tr("Fin à")} {endsAt(it.duration - (it.progress ?? 0) * it.duration)}</span> : null}
          </div>
        </div>
      </div>

      <div className="detail-actions">
        {showPlay && (
          <button className="btn btn-accent" onClick={primary} disabled={(it.type === 'show' || it.type === 'season') && !nextEp}>
            <Icon name="play" size={20} />
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.15 }}>
              {primaryLabel}
              {resume && it.duration ? <small style={{ fontWeight: 600, opacity: 0.8, fontSize: '.72rem' }}>{fmtRemaining((it.progress ?? 0) * it.duration, it.duration)}</small> : null}
            </span>
          </button>
        )}
        {resume && !isContainer && (
          <div className="action-col">
            <button className="icon-btn" onClick={() => playFromStart(it)} aria-label={tr("Depuis le début")}><Icon name="replay" size={20} /></button>
            {tr("Début")}
          </div>
        )}
        <div className={`action-col ${it.favorite ? 'on' : ''}`}>
          <button className="icon-btn" onClick={toggleFav} aria-label={tr("Ma liste")}><Icon name={it.favorite ? 'bookmark-fill' : 'bookmark'} size={20} /></button>
          {tr("Ma liste")}
        </div>
        {['movie', 'episode', 'show', 'season', 'video'].includes(it.type) && (
          <div className={`action-col ${it.watched ? 'on' : ''}`}>
            <button className="icon-btn" onClick={toggleWatched} aria-label={tr("Vu")}><Icon name={it.watched ? 'check-circle-fill' : 'check-circle'} size={20} /></button>
            {it.watched ? tr("Vu") : tr("Non vu")}
          </div>
        )}
        {trackLike && children && (
          <div className="action-col">
            <button className="icon-btn" onClick={() => playQueue([...children].sort(() => Math.random() - 0.5), 0)} aria-label={tr("Aléatoire")}><Icon name="shuffle" size={20} /></button>
            {tr("Aléatoire")}
          </div>
        )}
        {it.type === 'show' && (
          <div className="action-col">
            <button className="icon-btn" onClick={() => void playRandom(it.id).catch((e: Error) => toast(e.message, 'err'))} aria-label={tr("Épisode au hasard")}><Icon name="shuffle" size={20} /></button>
            {tr("Au hasard")}
          </div>
        )}
        {plEditable && children && (
          <div className={`action-col ${editing ? 'on' : ''}`}>
            <button className="icon-btn" onClick={() => setEditing((v) => !v)} aria-label={tr("Modifier")}><Icon name="list" size={20} /></button>
            {tr("Modifier")}
          </div>
        )}
        {canDownloadAll(it) && it.type !== 'show' && it.type !== 'season' && children && children.length > 0 && (() => {
          const leaves = children.filter((c) => !c.isFolder);
          const done = leaves.filter((c) => downloads[c.id]?.state === 'done').length;
          const all = leaves.length > 0 && done === leaves.length;
          return (
            <div className={`action-col ${all ? 'on' : ''}`}>
              <button className="icon-btn" onClick={() => (all ? navigate('/downloads') : void downloadItem(it))} aria-label={tr("Tout télécharger")}>
                <Icon name={all ? 'check-circle-fill' : 'download'} size={20} />
              </button>
              {all ? tr("Téléchargé") : done ? `${done}/${leaves.length}` : tr("Télécharger")}
            </div>
          );
        })()}
        {(dl || canDownload(it)) && it.type !== 'season' && (
          <div className={`action-col ${dl?.state === 'done' ? 'on' : ''}`}>
            <button className="icon-btn" onClick={() => (dl ? navigate('/downloads') : void downloadItem(it))} aria-label={tr("Télécharger")}>
              <Icon name={dl?.state === 'done' ? 'check-circle-fill' : 'download'} size={20} />
            </button>
            {dl ? (dl.state === 'done' ? tr("Téléchargé") : dl.state === 'failed' ? tr("Échec") : `${dl.total ? Math.round((dl.bytes / dl.total) * 100) : 0} %`) : tr("Télécharger")}
          </div>
        )}
        {it.type === 'show' && canUseDownloads() && (
          <div className={`action-col ${autoSeries ? 'on' : ''}`}>
            <button className="icon-btn" onClick={() => setAutoSheet(true)} aria-label={tr("Hors ligne")}><Icon name={autoSeries ? 'check-circle-fill' : 'download'} size={20} /></button>
            {autoSeries ? tr("{0} prêts", [autoSeries]) : tr("Hors ligne")}
          </div>
        )}
        {autoSheet && (
          <Sheet onClose={() => setAutoSheet(false)} label={tr("Téléchargements automatiques")}>
            <div className="sheet-title">{tr("Téléchargements automatiques")}</div>
            <p className="muted" style={{ margin: '0 16px 10px', fontSize: '.85rem' }}>{tr("Les prochains épisodes non vus sont téléchargés tout seuls, et ceux que tu as vus sont supprimés pour libérer de la place.")}</p>
            {[0, 2, 3, 5, 10].map((n) => (
              <SheetItem key={n} label={n ? tr("Garder {0} épisodes", [n]) : tr("Désactivé")} active={autoSeries === n} onClick={() => { setAutoSheet(false); setAutoSeries(it, n); }} />
            ))}
          </Sheet>
        )}
        {it.type === 'podcast' && canUseDownloads() && (
          <div className={`action-col ${autoDl ? 'on' : ''}`}>
            <button className="icon-btn" onClick={() => void toggleAutoPodcast(it)} aria-label={tr("Auto")}><Icon name={autoDl ? 'check-circle-fill' : 'download'} size={20} /></button>
            {tr("Auto")}
          </div>
        )}
        {(it.type === 'movie' || it.type === 'show') && <MyRating it={it} />}
        <div className="action-col">
          <button className="icon-btn" onClick={() => showActions(it)} aria-label={tr("Plus")}><Icon name="more" size={20} /></button>
          {tr("Plus")}
        </div>
      </div>
      {(typeof it.extra?.trailerUrl === 'string' || Boolean(it.extra?.localTrailers)) && (
        <div style={{ padding: '14px var(--pad) 0' }}>
          <button
            className="btn btn-soft"
            onClick={async () => {
              // Bande-annonce stockée sur le serveur : lue dans l'app (ExoPlayer) ; sinon lien YouTube
              const local = it.extra?.localTrailers ? await localTrailer(it.id).catch(() => null) : null;
              if (local) navigate(routes.play(local, '&start=0&trailer=1'));
              else if (typeof it.extra?.trailerUrl === 'string') openExternal(it.extra.trailerUrl);
              else toast(tr("Bande-annonce introuvable"), 'err');
            }}
          >
            <Icon name="play" size={18} /> {tr("Bande-annonce")}
          </button>
        </div>
      )}

      <Versions it={it} />

      {it.tagline && <p className="detail-tagline">« {it.tagline} »</p>}
      {it.overview && (
        <Resume key={it.id} it={it}>
          <p className={`detail-overview ${expanded ? '' : 'clamp'}`} onClick={() => setExpanded(!expanded)}>{it.overview}</p>
          {it.overview.length > 260 && <button className="read-more" onClick={() => setExpanded(!expanded)}>{expanded ? tr("Réduire") : tr("Lire la suite")}</button>}
        </Resume>
      )}
      {(it.type === 'movie' || (it.type === 'episode' && !it.watched)) && <WhereWasButton key={it.id} it={it} />}

      {(it.type === 'movie' || it.type === 'episode') && <MomentsRow refId={it.id} />}

      {(it.type === 'movie' || it.type === 'show') && !isKids && <Extra><PersonalNote it={it} /></Extra>}

      <div className="facts">
        {it.genres?.length ? <div className="fact"><div className="k">{tr("Genres")}</div><div className="v">{it.genres.join(', ')}</div></div> : null}
        {director?.length ? <div className="fact"><div className="k">{tr("Réalisation")}</div><div className="v">{director.join(', ')}</div></div> : null}
        {it.studio ? <div className="fact"><div className="k">Studio</div><div className="v">{it.studio}</div></div> : null}
        {it.mediaInfo?.videoCodec || it.mediaInfo?.audioCodec ? (
          <div className="fact"><div className="k">{tr("Technique")}</div><div className="v">{[it.mediaInfo.container, it.mediaInfo.videoCodec, it.mediaInfo.audioCodec].filter(Boolean).join(' · ')}</div></div>
        ) : null}
      </div>

      {(it.type === 'movie' || it.type === 'show') && <Extra><Warnings it={it} /></Extra>}

      {it.type === 'show' && children && children.length > 0 && (
        <section className="section">
          <div className="season-tabs">
            <div className="chip-row">
              {children.map((s) => (
                <button key={s.id} className={`chip ${season === s.id ? 'active' : ''}`} onClick={() => setSeason(s.id)}>
                  {s.title}
                  {s.unplayedCount ? <span className="badge accent" style={{ height: 18, minWidth: 18, fontSize: '.62rem' }}>{s.unplayedCount}</span> : s.watched ? <Icon name="check" size={14} /> : null}
                </button>
              ))}
            </div>
          </div>
          {nextEp && <WhereWasButton key={nextEp.id} it={nextEp} seasons={children} episodes={eps ?? []} />}
          <SeasonRecapButton show={it} seasons={children} current={season} />
          {!eps && <SkeletonList count={4} />}
          {eps && (
            <div className="episodes">
              {eps.map((e) => <Episode key={e.id} ep={e} kind={kinds[e.id]} onPlay={() => playItem(e, eps)} />)}
            </div>
          )}
        </section>
      )}

      {it.type === 'season' && children && (
        <div className="episodes" style={{ marginTop: 16 }}>
          {children.map((e) => <Episode key={e.id} ep={e} onPlay={() => playItem(e, children)} />)}
        </div>
      )}

      {editing && children && (
        <Section title={tr("Modifier la playlist")} sub={`${children.length}`}>
          <PlaylistEditor playlist={it} items={children} onChange={setChildren} onDone={() => setEditing(false)} onDeleted={() => history.back()} />
        </Section>
      )}

      {!editing && trackLike && children && (
        <Section title={it.type === 'podcast' ? tr("Épisodes") : tr("Titres")} sub={`${children.length}`}>
          <Tracks items={children} parent={it} />
        </Section>
      )}

      {saga && (
        <div className="saga">
          <div className="saga-head">
            <b>{tr("{0} sur {1} vus", [saga.seen, saga.total])}</b>
            {saga.next && (
              <button className="btn btn-sm btn-accent" onClick={() => navigate(routes.item(saga.next!.id))}>
                <Icon name="play" size={16} /> {saga.seen ? tr("Continuer la saga") : tr("Commencer la saga")}
              </button>
            )}
          </div>
          {!isKids && saga.total - saga.seen > 1 && <Extra><button className="btn btn-sm btn-soft" style={{ margin: '4px 0 10px' }} onClick={() => navigate(`/marathon?ref=${encodeURIComponent(it.id)}`)}><Icon name="clock" size={16} /> {tr("Préparer un marathon")}</button></Extra>}
          <div className="saga-bar"><div style={{ width: `${(saga.seen / saga.total) * 100}%` }} /></div>
          {saga.next && <div className="saga-next">{tr("Ensuite : {0}", [saga.next.title + (saga.next.year ? ` (${saga.next.year})` : '')])}</div>}
        </div>
      )}

      {!editing && !trackLike && children && children.length > 0 && ['artist', 'collection', 'playlist', 'folder', 'podcast', 'album'].includes(it.type) && (
        <Section title={it.type === 'artist' ? tr("Albums") : tr("Contenu")}>
          <div className={`grid ${shapeFor(children[0]) === 'square' ? 'square' : shapeFor(children[0]) === 'landscape' ? 'wide' : ''}`}>
            {children.map((c) => <Card key={c.id} it={c} />)}
          </div>
        </Section>
      )}

      {it.type === 'collection' && saga && children && <SagaMissing children={children} />}

      {(it.type === 'movie' || it.type === 'show') && <TmdbExtras item={it} hasCast={cast.length > 0} part="top" />}

      {cast.length > 0 && (
        <Section title={it.type === 'book' ? tr("Auteur et narration") : tr("Distribution")}>
          <div className="row-scroll">
            {cast.map((p, i) => (
              <button key={`${p.name}${i}`} className="person" onClick={() => navigate(routes.person(p.name, { provider: it.provider, id: p.id, image: p.image }))}>
                <div className="person-img"><Img src={p.image} fallback={<span>{initials(p.name)}</span>} /></div>
                <div className="person-name">{p.name}</div>
                {p.role && <div className="person-role">{p.role}</div>}
              </button>
            ))}
          </div>
        </Section>
      )}

      {similar.length > 0 && <Row title={tr("Titres similaires")} items={similar} />}
      {(it.type === 'movie' || it.type === 'show') && <TmdbExtras item={it} part="bottom" />}
      <div style={{ height: 30 }} />
    </div>
  );
}
