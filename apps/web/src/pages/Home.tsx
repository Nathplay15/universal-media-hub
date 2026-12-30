import { TimeBox } from '../ui/TimeBox';
import { PinnedRowView } from '../ui/PinnedRowView';
import { TonightRow } from '../ui/TonightRow';
import { syncWatchNext } from '../lib/watchNext';
import { SeerrRow } from '../ui/SeerrRow';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Library, MediaItem } from '@umh/types';
import { useApp } from '../App';
import { homeRows, homeErrors, listItems, decorate, related, search, type HomeRow } from '../direct/engine';
import { tmdbEnabled, tmdbInfo } from '../lib/tmdb';
import { continueEntries, favoritesStore, historyStore, setSetting, useSettings, useStore } from '../lib/store';
import { navigate, routes, useRoute } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Hero } from '../ui/Hero';
import { MoreCard, Row, Section } from '../ui/Row';
import { TvNow } from '../ui/TvNow';
import { SkeletonRow } from '../ui/Skeleton';
import { Notice } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Welcome } from './Welcome';
import { LibTile } from './Libraries';
import { tr } from '../i18n';
import { downloadsStore, myDownloads } from '../lib/downloads';
import { syncUpcomingWidget, syncWidget } from '../lib/widget';
import { byTime, type RowKind } from '../lib/homeTime';
import { favoriteDecadesAndGenres, MIX_KINDS, momentsFor, mixTracks, type MixKind } from '../lib/mixes';
import { MixTile } from '../ui/MixTile';
import { isKids } from '../lib/profiles';

interface LibRow {
  lib: Library;
  items: MediaItem[];
}

/** Cache mémoire : retour instantané sur l'accueil (après le lecteur, par ex.). */
let memo: { rows: HomeRow[]; libRows: LibRow[]; at: number } | null = null;
let sourceMemo = '';
let becauseMemo: { key: string; title: string; items: MediaItem[] } | null = null;

function useOnline(): boolean {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

export default function Home() {
  const offline = !useOnline();
  const dlCount = useStore(downloadsStore, (d) => myDownloads(d).filter((x) => x.state === 'done').length);
  const { libraries, libsLoading, sources, sourcesLoaded, errors, refresh } = useApp();
  const s = useSettings();
  const history = useStore(historyStore);
  const favs = useStore(favoritesStore);
  const [rows, setRows] = useState<HomeRow[]>(memo?.rows ?? []);
  const [libRows, setLibRows] = useState<LibRow[]>(memo?.libRows ?? []);
  const [loading, setLoading] = useState(!memo);
  const [tick, setTick] = useState(0);
  const [source, setSource] = useState(sourceMemo);
  const edit = useRoute().params.get('edit') === '1';

  useEffect(() => {
    if (libsLoading) return;
    let cancelled = false;
    if (!memo || Date.now() - memo.at > 60_000 || tick > 0) setLoading(!memo);
    const pRows = homeRows((partial) => {
      if (!cancelled) setRows(partial);
    }).then((r) => {
      if (!cancelled) setRows(r);
      return r;
    });
    // Ajouts récents pour les sources sans rangées dédiées
    const libsToShow = libraries.filter((l) => ['movie', 'show', 'album', 'video', 'collection'].includes(l.type) && !['jellyfin', 'emby', 'plex', 'kodi', 'subsonic', 'podcast', 'iptv', 'audiobookshelf'].includes(l.sourceType ?? ''));
    const pLibs = Promise.all(
      libsToShow.slice(0, 10).map((lib) =>
        listItems(lib.provider, lib.id, { limit: 20, sort: 'dateAdded', order: 'desc' })
          .then((r) => ({ lib, items: r.items.filter((i) => !i.isFolder || i.poster) }))
          .catch(() => ({ lib, items: [] as MediaItem[] })),
      ),
    ).then((r) => {
      const ok = r.filter((x) => x.items.length > 0);
      if (!cancelled) setLibRows(ok);
      return ok;
    });
    Promise.all([pRows, pLibs]).then(([r, l]) => {
      memo = { rows: r, libRows: l, at: Date.now() };
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [libraries, libsLoading, tick]);

  const localContinue = useMemo(() => {
    const serverIds = new Set(rows.filter((r) => /resume|ondeck|inprogress/.test(r.id)).flatMap((r) => r.items.map((i) => i.id)));
    return continueEntries(20)
      .filter((e) => !serverIds.has(e.ref))
      .map((e) => decorate({ ...e.item, progress: e.position / e.duration }));
  }, [history, rows]);

  // Écouté récemment : albums (ou titres seuls) de l'historique de musique, du plus récent au plus ancien
  const recentMusic = useMemo(() => {
    const seen = new Set<string>();
    const out: MediaItem[] = [];
    for (const e of Object.values(history).filter((x) => x.item.type === 'track').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      const t = e.item;
      const key = t.albumId ?? t.id;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t.albumId ? { id: t.albumId, provider: t.provider, type: 'album', title: t.album ?? t.title, artist: t.artist, poster: t.poster ?? t.thumb, isFolder: true } : t);
      if (out.length >= 16) break;
    }
    return out.map(decorate);
  }, [history]);

  // « Parce que tu as regardé… » : titres proches du dernier film ou de la dernière série vus
  const seeds = useMemo(() => {
    const seen = new Set<string>();
    const out: { ref: string; title: string }[] = [];
    for (const e of Object.values(history).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      const it = e.item;
      const ref = it.type === 'movie' ? it.id : it.type === 'episode' ? it.seriesId : it.type === 'show' ? it.id : undefined;
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      out.push({ ref, title: it.type === 'episode' ? it.seriesTitle ?? it.title : it.title });
      if (out.length >= 3) break;
    }
    return out;
  }, [history]);
  const seedKey = seeds.map((x) => x.ref).join('|');
  const [because, setBecause] = useState<{ title: string; items: MediaItem[] } | null>(becauseMemo);
  useEffect(() => {
    if (!seeds.length) return;
    if (becauseMemo && becauseMemo.key === seedKey) return;
    let cancelled = false;
    (async () => {
      for (const seed of seeds) {
        const items = (await related(seed.ref).catch(() => [] as MediaItem[])).filter((i) => i.id !== seed.ref);
        if (items.length >= 3) {
          becauseMemo = { key: seedKey, title: seed.title, items };
          if (!cancelled) setBecause(becauseMemo);
          return;
        }
      }
      // Le serveur n'a pas de titres similaires (Kodi, fichiers…) : recommandations TMDB retrouvées dans tes sources
      if (!tmdbEnabled()) return;
      const seed = seeds[0];
      const seedItem = Object.values(historyStore.get()).find((e) => e.item.id === seed.ref || e.item.seriesId === seed.ref)?.item;
      const base = seedItem?.type === 'episode' ? { ...seedItem, id: seed.ref, type: 'show' as const, title: seed.title, extra: {} } : seedItem;
      if (!base) return;
      const info = await tmdbInfo(base).catch(() => null);
      if (!info?.recommendations.length) return;
      const found = await Promise.all(
        info.recommendations.slice(0, 8).map((r) =>
          search(r.title, 6)
            .then((hits) => hits.find((h) => (h.type === 'movie' || h.type === 'show') && h.title.toLowerCase() === r.title.toLowerCase() && (!r.year || !h.year || Math.abs(h.year - r.year) <= 1)))
            .catch(() => undefined),
        ),
      );
      const items = found.filter((x): x is MediaItem => !!x && x.id !== seed.ref);
      if (items.length >= 3) {
        becauseMemo = { key: seedKey, title: seed.title, items };
        if (!cancelled) setBecause(becauseMemo);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [seedKey]);

  // Mix : playlists intelligentes locales (plus écoutés, récents, favoris oubliés)
  const hasMusic = libraries.some((l) => l.type === 'album');
  const mixes = useMemo(() => {
    const local: { kind: MixKind; count?: number }[] = MIX_KINDS.map((k) => ({ kind: k, count: mixTracks(k).length })).filter((m) => (m.count ?? 0) >= 3);
    if (!hasMusic) return local;
    // Mix des serveurs : ajouts du mois, jamais écoutés, puis tes décennies et genres préférés
    const { decades, genres } = favoriteDecadesAndGenres();
    const server: { kind: MixKind; count?: number }[] = [...momentsFor(new Date().getHours()).map((m) => ({ kind: `moment-${m}` as MixKind })), { kind: 'new' }, { kind: 'unheard' }, ...decades.map((d) => ({ kind: `decade-${d}` as MixKind })), ...genres.map((g) => ({ kind: `genre-${g}` as MixKind }))];
    return [...local, ...server];
  }, [history, favs, hasMusic]);

  const myList = useMemo(() => Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt)).map((f) => decorate(f.item)), [favs]);

  const heroItems = useMemo(() => {
    const seen = new Set<string>();
    const out: MediaItem[] = [];
    const push = (it: MediaItem) => {
      const key = it.seriesId ?? it.id;
      if (seen.has(key) || !(it.backdrop || it.thumb)) return;
      seen.add(key);
      out.push(it);
    };
    for (const r of rows) if (/latest|recent/.test(r.id)) r.items.filter((i) => i.type === 'movie' || i.type === 'show').slice(0, 3).forEach(push);
    for (const r of rows) if (/resume|ondeck|nextup/.test(r.id)) r.items.slice(0, 2).forEach(push);
    for (const r of libRows) r.items.slice(0, 2).forEach(push);
    return out.slice(0, 8);
  }, [rows, libRows]);

  // Widget « Reprendre » de l'écran d'accueil Android
  useEffect(() => {
    if (loading) return;
    const resume = [...rows.filter((r) => /resume|ondeck|inprogress/.test(r.id)).flatMap((r) => r.items), ...localContinue];
    syncWidget(resume, rows.filter((r) => r.id.endsWith(':nextup')).flatMap((r) => r.items));
    syncUpcomingWidget();
    syncWatchNext(resume);
  }, [rows, localContinue, loading]);

  if (sourcesLoaded && sources.length === 0) return <Welcome />;

  const hidden = new Set(s.hiddenRows);
  // Plusieurs sources : une barre pour n'afficher que l'une d'elles, et son nom à côté des rangées
  const rowSource = (id: string) => sources.find((x) => id.startsWith(`${x.id}:`));
  const shown = sources.filter((x) => x.enabled && (rows.some((r) => r.id.startsWith(`${x.id}:`)) || libRows.some((r) => r.lib.provider === x.id)));
  const only = shown.length > 1 && shown.some((x) => x.id === source) ? source : '';
  const mine = (it: MediaItem) => !only || it.provider === only || it.id.startsWith(`${only}:`);
  // Deux serveurs du même nom : l'adresse les distingue
  const chipName = (x: { id: string; name: string; baseUrl?: string }) => {
    if (shown.filter((y) => y.name === x.name).length < 2) return x.name;
    try {
      return `${x.name} · ${new URL(x.baseUrl ?? '').host}`;
    } catch {
      return x.name;
    }
  };
  const nameOf = (id?: string) => (shown.length > 1 && !only ? shown.filter((x) => x.id === id).map(chipName)[0] : undefined);
  const hasSeerr = !isKids && sources.some((x) => x.type === 'jellyseerr' && x.enabled);
  const resumeRows = rows.filter((r) => /resume|ondeck|inprogress/.test(r.id));
  const otherRows = rows.filter((r) => !/resume|ondeck|inprogress/.test(r.id));
  const continueAll = [...resumeRows.flatMap((r) => r.items), ...localContinue].filter(mine);
  const nextUpAll = otherRows.filter((r) => r.id.endsWith(':nextup')).flatMap((r) => r.items).filter(mine);
  const nothing = !loading && !libsLoading && !rows.length && !libRows.length && !continueAll.length;
  const browsable = libraries.filter((l) => l.type !== 'channel');

  // Blocs de l'accueil dans l'ordre par défaut, chacun avec une clé stable (personnalisation)
  const blocks: HomeBlock[] = [
    { key: 'continue', title: tr("Reprendre la lecture"), el: <Row title={tr("Reprendre la lecture")} items={continueAll} shape="landscape" />, empty: !continueAll.length },
    { key: 'nextup', title: tr("À suivre"), el: <Row title={tr("À suivre")} items={nextUpAll} shape="landscape" />, empty: !nextUpAll.length },
    { key: 'recentmusic', title: tr("Écouté récemment"), el: <Row title={tr("Écouté récemment")} items={recentMusic} shape="square" />, empty: recentMusic.length < 2 },
    { key: 'because', title: tr("Parce que tu as regardé…"), el: because ? <Row title={tr("Parce que tu as regardé {0}", [because.title])} items={because.items} /> : null, empty: !because },
    ...s.pinnedRows.map((p) => ({ key: `pin:${p.id}`, title: p.title, el: <PinnedRowView row={p} /> })),
    { key: 'time', title: tr("Tu as combien de temps ?"), el: <TimeBox libraries={libraries} nextUp={otherRows.filter((r) => r.id.endsWith(':nextup')).flatMap((r) => r.items)} />, empty: !libraries.some((l) => l.type === 'movie') },
    { key: 'tonight', title: tr("Ce soir à la télé"), el: <TonightRow libraries={libraries} />, empty: !libraries.some((l) => l.type === 'channel') },
    {
      key: 'mixes',
      title: tr("Tes mix"),
      empty: !mixes.length,
      el: !mixes.length ? null : (
        <Section title={tr("Tes mix")}>
          <div className="row-scroll">
            {mixes.map((m) => <MixTile key={m.kind} kind={m.kind} count={m.count} />)}
          </div>
        </Section>
      ),
    },
    { key: 'mylist', title: tr("Ma liste"), el: <Row title={tr("Ma liste")} items={myList} more={{ onClick: () => navigate('/mylist') }} />, empty: !myList.length },
    {
      key: 'libraries',
      title: tr("Vos bibliothèques"),
      empty: !s.homeShowLibraries || !browsable.length,
      el: !s.homeShowLibraries || !browsable.length ? null : (
        <Section title={tr("Vos bibliothèques")} more={{ label: tr("Explorer"), onClick: () => navigate('/libraries') }} moreCard>
          <div className="row-scroll">
            {browsable.slice(0, 14).map((l) => (
              <div key={`${l.provider}:${l.id}`} style={{ width: 168, flex: 'none' }}>
                <LibTile lib={l} />
              </div>
            ))}
            <MoreCard label={tr("Explorer")} onClick={() => navigate('/libraries')} />
          </div>
        </Section>
      ),
    },
    ...otherRows.filter((r) => !r.id.endsWith(':nextup')).map((r) => ({ key: r.id, title: r.title, el: <Row title={r.title} items={r.items} shape={r.shape} sub={r.title.includes(rowSource(r.id)?.name ?? '\0') ? undefined : nameOf(rowSource(r.id)?.id)} /> })),
    ...libRows.map(({ lib, items }) => ({
      key: `lib:${lib.provider}:${lib.id}`,
      title: tr("Ajouts récents · {0}", [lib.name]),
      el: <Row title={tr("Ajouts récents · {0}", [lib.name])} items={items} sub={nameOf(lib.provider)} more={{ onClick: () => navigate(routes.library(lib.provider, lib.id)) }} />,
    })),
    // Seerr : ce qui n'est pas (encore) sur les serveurs, à demander en un geste
    ...(hasSeerr
      ? [
          { key: 'seerr:trending', title: tr("Tendances à demander"), el: <SeerrRow title={tr("Tendances à demander")} sub="Seerr" load={(c) => c.discover('trending')} /> },
          { key: 'seerr:movies', title: tr("Films populaires à demander"), el: <SeerrRow title={tr("Films populaires à demander")} sub="Seerr" load={(c) => c.discover('movies')} /> },
          { key: 'seerr:upcoming', title: tr("Films à venir"), el: <SeerrRow title={tr("Films à venir")} sub="Seerr" load={(c) => c.discover('upcoming-movies')} /> },
        ]
      : []),
  ].filter((b, i, all) => all.findIndex((x) => x.key === b.key) === i);
  // Une seule source choisie : ses rangées, et ce qu'on y a en cours
  const ofSource = (k: string) => k === 'continue' || k === 'nextup' || k.startsWith(`${only}:`) || k.startsWith(`lib:${only}:`);
  const kindOf = (k: string): RowKind => {
    if (k === 'continue' || k === 'nextup') return 'resume';
    if (k === 'tonight' || k === 'time') return 'tv';
    if (k === 'mixes' || k === 'recentmusic') return 'music';
    const lib = k.startsWith('lib:') ? libraries.find((l) => k === `lib:${l.provider}:${l.id}`)?.type : rows.find((r) => r.id === k)?.items[0]?.type;
    return lib === 'album' || lib === 'track' ? 'music' : lib === 'podcast' || lib === 'book' ? 'spoken' : lib === 'movie' || lib === 'show' || lib === 'episode' ? 'video' : 'other';
  };
  /** Mode simple : reprendre, sa liste, ses bibliothèques et leurs nouveautés */
  const basic = (k: string) => ['continue', 'nextup', 'mylist', 'libraries', 'recentmusic'].includes(k) || k.startsWith('lib:') || /latest|recent/.test(k);
  const inOrder = orderBlocks(blocks, s.homeOrder).filter((b) => (!only || ofSource(b.key)) && (!s.simpleMode || basic(b.key)));
  const ordered = s.homeByTime && !edit ? byTime(inOrder, new Date().getHours(), kindOf) : inOrder;
  const pickSource = (id: string) => {
    sourceMemo = id;
    setSource(id);
  };

  return (
    <div>
      <TopBar
        brand
        overlay={heroItems.length > 0 && s.homeHero && !edit}
        right={
          <>
            <button className="icon-btn glass" onClick={() => navigate(routes.search())} aria-label={tr("Rechercher")}><Icon name="search" size={20} /></button>
            <button
              className="icon-btn glass"
              aria-label={tr("Actualiser")}
              onClick={() => {
                memo = null;
                refresh(true);
                setTick((t) => t + 1);
              }}
            >
              <Icon name="refresh" size={19} className={libsLoading || loading ? 'spin' : ''} />
            </button>
          </>
        }
      />
      {edit ? null : !s.homeHero ? <div style={{ height: 'calc(var(--safe-top) + 64px)' }} /> : heroItems.length > 0 ? <Hero items={heroItems} /> : loading ? <div className="hero skeleton" style={{ borderRadius: 0 }} /> : null}
      {!edit && shown.length > 1 && (
        <div className="chip-row home-sources" role="group" aria-label={tr("Sources")}>
          {[{ id: '', name: tr("Tout") }, ...shown].map((x) => (
            <button key={x.id} className={`chip ${only === x.id ? 'active' : ''}`} aria-pressed={only === x.id} onClick={() => pickSource(x.id)}>{chipName(x)}</button>
          ))}
        </div>
      )}
      {!edit && <TvNow />}

      {offline && dlCount > 0 && !edit && (
        <Notice kind="info" actions={<button className="btn btn-sm btn-accent" onClick={() => navigate('/downloads')}><Icon name="download" size={16} /> {tr("Mes téléchargements")}</button>}>
          <b>{tr("Pas de connexion")}</b>
          <div style={{ fontSize: '.85rem', opacity: 0.85, marginTop: 4 }}>{tr("{0} élément(s) disponibles hors ligne sur ce téléphone.", [dlCount])}</div>
        </Notice>
      )}

      {errors.length > 0 && !(offline && dlCount > 0) && (
        <Notice
          actions={
            <>
              <button className="btn btn-sm btn-soft" onClick={() => refresh(true)}><Icon name="refresh" size={16} /> {tr("Réessayer")}</button>
              <button className="btn btn-sm btn-soft" onClick={() => navigate(routes.settings('sources'))}>{tr("Gérer les sources")}</button>
            </>
          }
        >
          <b>{errors.length === 1 ? tr("Une source ne répond pas") : tr("{0} sources ne répondent pas", [errors.length])}</b>
          {errors.slice(0, 3).map((e) => <div key={e} style={{ fontSize: '.82rem', opacity: 0.85, marginTop: 4 }}>{e}</div>)}
        </Notice>
      )}

      {edit ? (
        <HomeEditor blocks={blocks} />
      ) : (
        ordered.filter((b) => !hidden.has(b.key)).map((b) => <div key={b.key}>{b.el}</div>)
      )}

      {(loading || libsLoading) && rows.length === 0 && (
        <>
          <SkeletonRow shape="landscape" count={4} />
          <SkeletonRow />
          <SkeletonRow />
        </>
      )}

      {nothing && errors.length === 0 && homeErrors.size > 0 && (
        <Notice kind="err" actions={<button className="btn btn-sm btn-soft" onClick={() => refresh(true)}>{tr("Réessayer")}</button>}>
          <b>{tr("L'accueil n'a pas pu être chargé")}</b>
          {[...homeErrors].slice(0, 3).map(([n, m]) => <div key={n} style={{ fontSize: '.82rem', opacity: 0.85, marginTop: 4 }}>{n} : {m}</div>)}
        </Notice>
      )}
      {nothing && errors.length === 0 && homeErrors.size === 0 && (
        <Notice kind="info" actions={<button className="btn btn-sm btn-accent" onClick={() => navigate('/libraries')}>{tr("Parcourir mes sources")}</button>}>
          {tr("Rien à reprendre pour l'instant. Lance un film ou un épisode et il apparaîtra ici ; en attendant, parcours tes bibliothèques dans l'onglet Explorer.")}
        </Notice>
      )}
      {!edit && !loading && !isKids && !s.simpleMode && (
        <div className="center" style={{ padding: '18px 0 4px' }}>
          <button className="btn btn-sm btn-soft" onClick={() => navigate('/?edit=1')}><Icon name="sliders" size={16} /> {tr("Personnaliser l'accueil")}</button>
        </div>
      )}
      <div style={{ height: 20 }} />
    </div>
  );
}

interface HomeBlock {
  key: string;
  title: string;
  el: ReactNode;
  empty?: boolean;
}

function orderBlocks(blocks: HomeBlock[], order: string[]): HomeBlock[] {
  const known = order.map((k) => blocks.find((b) => b.key === k)).filter((b): b is HomeBlock => !!b);
  return [...known, ...blocks.filter((b) => !order.includes(b.key))];
}

/** Mode « Personnaliser l'accueil » : afficher, masquer et déplacer chaque rangée. */
function HomeEditor({ blocks }: { blocks: HomeBlock[] }) {
  const s = useSettings();
  const list = orderBlocks(blocks, s.homeOrder);
  const hidden = new Set(s.hiddenRows);
  const move = (i: number, d: number) => {
    const keys = list.map((b) => b.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setSetting('homeOrder', keys);
  };
  const toggle = (k: string) => setSetting('hiddenRows', hidden.has(k) ? s.hiddenRows.filter((x) => x !== k) : [...s.hiddenRows, k]);
  return (
    <div className="home-editor">
      <h1 className="page-title">{tr("Personnaliser l'accueil")}</h1>
      <p className="page-sub">{tr("Masque les rangées inutiles et range les autres dans l'ordre que tu préfères.")}</p>
      <button className={`home-edit-row ${s.homeHero ? '' : 'off'}`} onClick={() => setSetting('homeHero', !s.homeHero)}>
        <Icon name={s.homeHero ? 'eye' : 'eye-off'} size={20} />
        <span className="t">{tr("Grande bannière en haut")}</span>
      </button>
      {list.map((b, i) => (
        <div key={b.key} className={`home-edit-row ${hidden.has(b.key) ? 'off' : ''}`}>
          <button className="icon-btn" onClick={() => toggle(b.key)} aria-label={hidden.has(b.key) ? tr("Afficher") : tr("Masquer")}><Icon name={hidden.has(b.key) ? 'eye-off' : 'eye'} size={20} /></button>
          <span className="t">{b.title}{b.empty ? <small> {tr("· vide pour l'instant")}</small> : null}</span>
          <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={tr("Monter")}><Icon name="chevron-up" size={20} /></button>
          <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label={tr("Descendre")}><Icon name="chevron-down" size={20} /></button>
        </div>
      ))}
      <div className="center" style={{ gap: 10, padding: '18px 0' }}>
        <button className="btn btn-sm btn-soft" onClick={() => { setSetting('homeOrder', []); setSetting('hiddenRows', []); setSetting('homeHero', true); }}>{tr("Réinitialiser")}</button>
        <button className="btn btn-sm btn-accent" onClick={() => navigate('/', true)}><Icon name="check" size={16} /> {tr("Terminé")}</button>
      </div>
    </div>
  );
}
