import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ListOpts, MediaItem } from '@umh/types';
import { useApp } from '../App';
import { genres as loadGenres, listItems } from '../direct/engine';
import { createStore, setSetting, useSettings, useStore } from '../lib/store';
import { TopBar } from '../ui/Layout';
import { Card, shapeFor } from '../ui/Card';
import { Icon } from '../ui/icons';
import { Sheet, SheetItem } from '../ui/Sheet';
import { SkeletonGrid } from '../ui/Skeleton';
import { Empty, Notice } from '../ui/Empty';
import { FolderView } from './BrowsePage';
import PhotosPage from './PhotosPage';
import { ListRow } from '../ui/ListRow';
import { tr, locale } from '../i18n';
import { Img } from '../ui/Img';
import { playItem } from '../lib/actions';
import { navigate, routes } from '../lib/router';
import { groupVersions } from '../lib/dupes';
import { toast } from '../ui/toast';
import { fmtDuration } from '../lib/format';

const SORTS: { value: NonNullable<ListOpts['sort']>; label: string; defOrder: 'asc' | 'desc' }[] = [
  { value: 'title', label: tr("Titre"), defOrder: 'asc' },
  { value: 'dateAdded', label: tr("Date d'ajout"), defOrder: 'desc' },
  { value: 'year', label: tr("Année de sortie"), defOrder: 'desc' },
  { value: 'rating', label: tr("Note"), defOrder: 'desc' },
  { value: 'duration', label: tr("Durée"), defOrder: 'asc' },
  { value: 'random', label: tr("Aléatoire"), defOrder: 'asc' },
];

interface LibPrefs {
  sort: NonNullable<ListOpts['sort']>;
  order: 'asc' | 'desc';
  view: 'grid' | 'list';
}

const prefsStore = createStore<Record<string, LibPrefs>>('umh_lib_prefs', {}, false);
const PAGE = 60;

export default function LibraryPage({ provider, libId }: { provider: string; libId: string }) {
  const { libraries } = useApp();
  const lib = libraries.find((l) => l.provider === provider && l.id === libId);
  if (lib?.type === 'photo') return <PhotosPage provider={provider} libId={libId} title={lib.name} />;
  if (lib?.type === 'folder' && !['jellyfin', 'emby', 'plex'].includes(lib.sourceType ?? '')) {
    return <FolderView title={lib.name} load={() => listItems(provider, libId, { limit: 5000 }).then((r) => r.items)} rootRef={`${provider}:${encodeURIComponent(libId)}`} />;
  }
  return <GridLibrary provider={provider} libId={libId} />;
}

function GridLibrary({ provider, libId }: { provider: string; libId: string }) {
  const { libraries } = useApp();
  const lib = libraries.find((l) => l.provider === provider && l.id === libId);
  const key = `${provider}:${libId}`;
  const prefs = useStore(prefsStore, (p) => p[key]) ?? { sort: 'title', order: 'asc', view: 'grid' };
  const setPrefs = (p: Partial<LibPrefs>) => prefsStore.set((all) => ({ ...all, [key]: { ...prefs, ...p } }));
  const [filter, setFilter] = useState<ListOpts['filter']>('all');
  const [genre, setGenre] = useState<string | undefined>();
  const [genreList, setGenreList] = useState<string[]>([]);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'sort' | 'genre' | null>(null);
  const [pick, setPick] = useState<MediaItem | null>(null);
  const lastPicks = useRef<string[]>([]);
  /** Un élément au hasard, avec les filtres et le genre choisis (sans reproposer les derniers) */
  const surprise = async () => {
    try {
      const r = await listItems(provider, libId, { limit: 40, sort: 'random', filter, genre });
      const pool = r.items.filter((i) => !lastPicks.current.includes(i.id));
      const it = (pool.length ? pool : r.items)[Math.floor(Math.random() * (pool.length || r.items.length))];
      if (!it) return toast(tr("Rien à proposer avec ces filtres"), 'info');
      lastPicks.current = [...lastPicks.current.slice(-10), it.id];
      setPick(it);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  // Rangée d'accueil avec ces filtres (bibliothèque + tri + filtre + genre)
  const pins = useSettings().pinnedRows;
  const pinId = `${provider}:${libId}|${prefs.sort}|${prefs.order}|${filter}|${genre ?? ''}`;
  const pinned = pins.some((p) => p.id === pinId);
  const togglePin = () => {
    if (pinned) {
      setSetting('pinnedRows', pins.filter((p) => p.id !== pinId));
      toast(tr("Retirée de l'accueil"), 'ok');
      return;
    }
    const parts = [genre, filter === 'unwatched' ? tr("non vus") : filter === 'favorites' ? tr("favoris") : '', prefs.sort === 'dateAdded' ? tr("récents") : prefs.sort === 'rating' ? tr("les mieux notés") : ''].filter(Boolean);
    const title = parts.length ? `${lib?.name ?? ''} · ${parts.join(', ')}` : (lib?.name ?? tr("Bibliothèque"));
    setSetting('pinnedRows', [...pins, { id: pinId, title, provider, libId, sort: prefs.sort, order: prefs.order, filter: filter ?? 'all', genre }].slice(-12));
    toast(tr("Ajoutée à l'accueil : {0}", [title]), 'ok');
  };
  const sentinel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const gen = useRef(0);

  /** Position côté serveur : différente du nombre affiché quand le filtre est appliqué dans l'app (Kavita, Audiobookshelf…) */
  const scanned = useRef(0);
  const [localFilter, setLocalFilter] = useState(false);

  const load = useCallback(
    async (reset: boolean) => {
      if (busy.current && !reset) return;
      busy.current = true;
      const my = reset ? ++gen.current : gen.current;
      setLoading(true);
      if (reset) {
        setError(null);
        scanned.current = 0;
        setLocalFilter(false);
      }
      try {
        // Filtre local : on enchaîne les pages tant qu'aucune ne donne de résultat, sans boucler sur la même
        for (let pages = 0; pages < 25; pages++) {
          const r = await listItems(provider, libId, { offset: scanned.current, limit: PAGE, sort: prefs.sort, order: prefs.order, filter, genre });
          if (my !== gen.current) return;
          scanned.current += r.scanned;
          if (r.filteredLocally) setLocalFilter(true);
          setTotal(r.total);
          const first = reset && pages === 0;
          setItems((prev) => (first ? r.items : [...prev, ...r.items.filter((x) => !prev.some((p) => p.id === x.id))]));
          if (r.items.length > 0 || r.scanned === 0 || scanned.current >= r.total) break;
        }
      } catch (e) {
        if (my === gen.current) setError((e as Error).message);
      } finally {
        if (my === gen.current) setLoading(false);
        busy.current = false;
      }
    },
    [provider, libId, prefs.sort, prefs.order, filter, genre],
  );

  useEffect(() => {
    setItems([]);
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, libId, prefs.sort, prefs.order, filter, genre]);

  useEffect(() => {
    loadGenres(provider, libId).then(setGenreList).catch(() => {});
  }, [provider, libId]);

  const dupes = useSettings().groupDuplicates;
  const view = useMemo(() => (dupes ? groupVersions(items) : items), [items, dupes]);
  const hasMore = scanned.current < total;
  const shown = localFilter ? (hasMore ? null : items.length) : total || null;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((e) => {
      if (e[0].isIntersecting && !busy.current) void load(false);
    }, { rootMargin: '900px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, load, items.length]);

  const shape = items[0] ? shapeFor(items[0]) : lib?.type === 'album' ? 'square' : 'poster';
  const gridCls = shape === 'landscape' ? 'wide' : shape === 'square' || shape === 'circle' ? 'square' : '';
  const sortLabel = SORTS.find((s) => s.value === prefs.sort)?.label ?? tr("Titre");

  return (
    <div>
      <TopBar back title={lib?.name ?? tr("Bibliothèque")} right={
        <button className="icon-btn" onClick={() => setPrefs({ view: prefs.view === 'grid' ? 'list' : 'grid' })} aria-label={tr("Changer l'affichage")}>
          <Icon name={prefs.view === 'grid' ? 'list' : 'grid'} size={20} />
        </button>
      } />
      <h1 className="page-title">{lib?.name ?? tr("Bibliothèque")}</h1>
      <p className="page-sub">{shown !== null ? tr("{0} élément{1}", [shown.toLocaleString(locale), shown > 1 ? 's' : '']) : loading ? tr("Chargement…") : ''}{lib?.sourceName ? ` · ${lib.sourceName}` : ''}</p>

      <div className="chip-row" style={{ marginTop: 14, marginBottom: 14 }}>
        <button className="chip" onClick={() => setSheet('sort')}>
          <Icon name="sort" size={16} /> {sortLabel} {prefs.sort !== 'random' && <Icon name={prefs.order === 'asc' ? 'chevron-up' : 'chevron-down'} size={14} />}
        </button>
        {(['all', 'unwatched', 'favorites'] as const).filter((f) => f !== 'unwatched' || !['album', 'artist', 'track', 'channel', 'playlist'].includes(lib?.type ?? '')).map((f) => (
          <button key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? tr("Tout") : f === 'unwatched' ? tr("Non vus") : tr("Favoris")}
          </button>
        ))}
        {genreList.length > 0 && (
          <button className={`chip ${genre ? 'active' : ''}`} onClick={() => setSheet('genre')}>
            <Icon name="filter" size={15} /> {genre ?? tr("Genres")}
          </button>
        )}
        {genre && <button className="chip" onClick={() => setGenre(undefined)}><Icon name="x" size={14} /></button>}
        <button className="chip" onClick={() => void surprise()}><Icon name="shuffle" size={15} /> {tr("Surprends-moi")}</button>
        <button className={`chip ${pinned ? 'active' : ''}`} onClick={togglePin} aria-pressed={pinned}><Icon name="home" size={15} /> {pinned ? tr("Sur l'accueil") : tr("Épingler à l'accueil")}</button>
      </div>
      {pick && (
        <Sheet onClose={() => setPick(null)} label={tr("Surprends-moi")}>
          <div className="surprise">
            <div className="art"><Img src={pick.backdrop ?? pick.thumb ?? pick.poster} fallback={<Icon name="film" size={40} />} /></div>
            <div className="b">
              <div className="k">{tr("Et pourquoi pas…")}</div>
              <div className="t">{pick.title}</div>
              <div className="m">{[pick.year, pick.duration ? fmtDuration(pick.duration) : null, pick.genres?.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</div>
              {pick.overview && <p className="o">{pick.overview}</p>}
              <div className="a">
                {!pick.isFolder && <button className="btn btn-accent" onClick={() => { const it = pick; setPick(null); playItem(it); }}><Icon name="play" size={18} /> {tr("Lire")}</button>}
                <button className="btn btn-soft" onClick={() => { const it = pick; setPick(null); navigate(routes.item(it.id)); }}>{tr("Voir la fiche")}</button>
                <button className="btn btn-soft" onClick={() => void surprise()}><Icon name="shuffle" size={16} /> {tr("Autre")}</button>
              </div>
            </div>
          </div>
        </Sheet>
      )}

      {error && <Notice actions={<button className="btn btn-sm btn-soft" onClick={() => load(true)}>{tr("Réessayer")}</button>}>{error}</Notice>}

      {items.length === 0 && loading && <SkeletonGrid shape={shape === 'circle' ? 'square' : shape} />}
      {items.length === 0 && !loading && !error && (
        <Empty icon="filter" title={tr("Rien ici")} text={filter !== 'all' || genre ? tr("Aucun élément ne correspond à ces filtres.") : tr("Cette bibliothèque est vide.")} />
      )}

      {items.length > 0 && prefs.view === 'grid' && (
        <div className={`grid ${gridCls}`}>
          {view.map((it) => (
            <Card key={it.id} it={it} shape={shape} />
          ))}
        </div>
      )}
      {items.length > 0 && prefs.view === 'list' && (
        <div className="list">
          {view.map((it) => (
            <ListRow key={it.id} it={it} />
          ))}
        </div>
      )}
      <div ref={sentinel} style={{ height: 1 }} />
      {loading && items.length > 0 && <div className="center" style={{ padding: 30 }}><div className="spinner sm" /></div>}

      {sheet === 'sort' && (
        <Sheet onClose={() => setSheet(null)} label={tr("Trier")}>
          <div className="sheet-title">{tr("Trier par")}</div>
          {SORTS.map((s) => (
            <SheetItem
              key={s.value}
              label={s.label}
              active={prefs.sort === s.value}
              icon={<Icon name={prefs.sort === s.value ? (prefs.order === 'asc' ? 'chevron-up' : 'chevron-down') : 'sort'} />}
              right={prefs.sort === s.value && s.value !== 'random' ? (prefs.order === 'asc' ? tr("Croissant") : tr("Décroissant")) : undefined}
              onClick={() => {
                if (prefs.sort === s.value) setPrefs({ order: prefs.order === 'asc' ? 'desc' : 'asc' });
                else setPrefs({ sort: s.value, order: s.defOrder });
                setSheet(null);
              }}
            />
          ))}
        </Sheet>
      )}
      {sheet === 'genre' && (
        <Sheet onClose={() => setSheet(null)} label={tr("Genres")}>
          <div className="sheet-title">{tr("Genres")}</div>
          <SheetItem label={tr("Tous les genres")} active={!genre} icon={<Icon name="grid" />} onClick={() => { setGenre(undefined); setSheet(null); }} />
          {genreList.map((g) => (
            <SheetItem key={g} label={g} active={genre === g} icon={<Icon name={genre === g ? 'check' : 'filter'} />} onClick={() => { setGenre(g); setSheet(null); }} />
          ))}
        </Sheet>
      )}
    </div>
  );
}
