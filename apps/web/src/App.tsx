import { cachedItem } from './direct/engine';
import { syncRemoteServer } from './lib/tvRemote';
import { startScrobbler } from './lib/scrobble';
import { OpenLinkPage } from './pages/OpenLinkPage';
import { planDigest } from './lib/digest';
import { refreshAlarms } from './lib/alarms';
import { startFamily } from './lib/family';
import { startServerWatch } from './lib/serverWatch';
import { FixItemHost } from './ui/FixItem';
import { WhatsNewHost } from './ui/WhatsNew';
import { SetupGuide, setupPending } from './ui/SetupGuide';
import { remindMatches } from './lib/teams';
import { startAudioDevices } from './lib/audioDevices';
import { isMixKind, type MixKind } from './lib/mixes';
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { UpdateSheet } from './ui/UpdateSheet';
import type { Library } from '@umh/types';
import { listLibraries, getSources, onSourcesChanged, providerErrors } from './direct/engine';
import type { DirectSource } from './direct/vault';
import { navigate, useRoute, type Route } from './lib/router';
import { settingsStore, useSettings, useStore } from './lib/store';
import { audioStore } from './player/audioStore';
import { Layout } from './ui/Layout';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Toasts, toast } from './ui/toast';
import { tr } from './i18n';
import { ItemActionsHost } from './ui/ItemActions';
import { SelectBar } from './ui/SelectBar';
import { CastHost } from './ui/CastUi';
import { TogetherHost } from './ui/Together';
import { ScreensaverHost } from './ui/Screensaver';
import { ShareSheetHost } from './ui/ShareSheet';
import { PlaylistSheetHost } from './ui/PlaylistSheet';
import { AudioPlayer } from './player/AudioPlayer';
import Home from './pages/Home';
import { isKids, needsPicker } from './lib/profiles';
import { isVideoPlaying, startScreenTime, type LockReason } from './lib/screenTime';
import { ScreenLock } from './ui/ScreenLock';
import { maybeAutoBackup } from './lib/backup';
import { maybeTvSync } from './lib/deviceLink';
import { GuestHost } from './ui/GuestHost';
import { SyncAskHost } from './ui/SyncAskHost';
import { maybeTraktSync } from './lib/trakt';
import { startRecorder } from './lib/recorder';
import { startRemoteKeys } from './lib/remoteKeys';
import { startCloudSync } from './lib/cloudSync';
import { maybePlexWatchlist } from './lib/plexWatchlist';
if (isKids) document.documentElement.classList.add('kids');
import { ProfilePicker } from './ui/ProfilePicker';

import Libraries from './pages/Libraries';
const BigTitlesPage = lazy(() => import('./pages/BigTitlesPage'));
const SleepPage = lazy(() => import('./pages/SleepPage'));
const NightPage = lazy(() => import('./pages/SleepPage').then((m) => ({ default: m.NightPage })));
const GamePage = lazy(() => import('./pages/GamePage'));
const PartyPage = lazy(() => import('./pages/PartyPage'));
const QuizPage = lazy(() => import('./pages/QuizPage'));
const HomeTvPage = lazy(() => import('./pages/HomeTvPage'));
const BooksPage = lazy(() => import('./pages/BooksPage'));
const GamesPage = lazy(() => import('./pages/GamesPage'));
const MarathonPage = lazy(() => import('./pages/MarathonPage'));
const DiscoverPage = lazy(() => import('./pages/DiscoverPage'));
const JukeboxPage = lazy(() => import('./pages/JukeboxPage'));
const FetchesPage = lazy(() => import('./pages/FetchesPage'));
const WordsPage = lazy(() => import('./pages/WordsPage'));
const ButtonsPage = lazy(() => import('./pages/ButtonsPage'));
const WishesPage = lazy(() => import('./pages/WishesPage'));
const TonightPage = lazy(() => import('./pages/TonightPage'));
const ImportPlaylistPage = lazy(() => import('./pages/ImportPlaylistPage'));
const ChoosePage = lazy(() => import('./pages/ChoosePage'));
const WeekPage = lazy(() => import('./pages/WeekPage'));
const ChallengesPage = lazy(() => import('./pages/ChallengesPage'));
const LinksPage = lazy(() => import('./pages/LinksPage'));
const MultiPage = lazy(() => import('./pages/MultiPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const ItemPage = lazy(() => import('./pages/ItemPage'));
const BrowsePage = lazy(() => import('./pages/BrowsePage'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const MyListPage = lazy(() => import('./pages/MyListPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const LiveTvPage = lazy(() => import('./pages/LiveTvPage'));
const PlayerPage = lazy(() => import('./pages/PlayerPage'));
const RemotePage = lazy(() => import('./pages/RemotePage'));
const RequestsPage = lazy(() => import('./pages/RequestsPage'));
const DownloadsPage = lazy(() => import('./pages/DownloadsPage'));
const ReaderPage = lazy(() => import('./pages/ReaderPage'));
const PhotoPage = lazy(() => import('./pages/PhotoPage'));
const HeardPage = lazy(() => import('./pages/HeardPage'));
const AlarmsPage = lazy(() => import('./pages/AlarmsPage'));
const RemotesPage = lazy(() => import('./pages/RemotesPage'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const MixPage = lazy(() => import('./pages/MixPage'));
const YoutubePage = lazy(() => import('./pages/YoutubePage'));
const SpotifyPage = lazy(() => import('./pages/SpotifyPage'));
const PodcastsPage = lazy(() => import('./pages/PodcastsPage'));
const PersonPage = lazy(() => import('./pages/PersonPage'));

export interface AppCtxValue {
  libraries: Library[];
  libsLoading: boolean;
  sources: DirectSource[];
  sourcesLoaded: boolean;
  errors: string[];
  refresh: (force?: boolean) => void;
}

export const AppCtx = createContext<AppCtxValue>({ libraries: [], libsLoading: true, sources: [], sourcesLoaded: false, errors: [], refresh: () => {} });

export function useApp(): AppCtxValue {
  return useContext(AppCtx);
}

function PageFallback() {
  return (
    <div className="center" style={{ paddingTop: '30vh' }}>
      <div className="spinner" />
    </div>
  );
}

export default function App() {
  const [picking, setPicking] = useState(needsPicker);
  if (picking) return <ProfilePicker onDone={() => setPicking(false)} />;
  return <MainApp />;
}

const routeKey = (r: Route) => `${r.path}?${r.params.toString()}`;

/** Pages qui restent affichées à côté d'une fiche sur grand écran */
const isListPage = (p: string) => p === '/libraries' || p === '/search' || p === '/mylist' || p === '/browse' || p === '/calendar' || p.startsWith('/library/') || p.startsWith('/mix/');

/** Tablette ou téléphone pliant ouvert (pas la TV, où la télécommande a besoin d'une seule colonne) */
const WIDE = '(min-width: 840px)';
function useTwoPanes(): boolean {
  const on = useSettings().twoPanes;
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const f = () => setWide(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on && wide && !document.documentElement.classList.contains('tv');
}

function renderPage(route: Route): { page: JSX.Element; fullscreen: boolean } {
  const p = route.path;
  const key = routeKey(route);
  let page: JSX.Element;
  let fullscreen = false;
  if (p === '/read') {
    fullscreen = true;
    page = <ReaderPage key={key} refId={route.params.get('ref') ?? ''} />;
  } else if (p === '/play') {
    fullscreen = true;
    page = <PlayerPage key={key} refId={route.params.get('ref') ?? ''} start={route.params.get('start')} trailer={route.params.get('trailer') === '1'} mode={(['shuffle', 'marathon'] as const).find((m) => m === route.params.get('mode'))} tv={route.params.get('tv') ? { id: route.params.get('tv')!, n: Number(route.params.get('n')) || 0 } : undefined} />;
  } else if (p === '/photo') {
    fullscreen = true;
    page = <PhotoPage key={key} refId={route.params.get('ref') ?? ''} show={route.params.get('show') === '1'} />;
  } else if (p === '/multi') {
    fullscreen = true;
    page = <MultiPage />;
  } else if (p === '/remote') {
    fullscreen = true;
    page = <RemotePage sourceId={route.params.get('source') ?? ''} refId={route.params.get('ref') ?? undefined} />;
  } else if (p === '/game') {
    fullscreen = true;
    page = <GamePage key={key} refId={route.params.get('ref') ?? ''} />;
  } else if (p === '/night') {
    fullscreen = true;
    page = <NightPage />;
  } else if (p === '/libraries') page = <Libraries />;
  else if (p.startsWith('/library/')) page = <LibraryPage key={key} provider={route.parts[1] ?? ''} libId={route.parts.slice(2).join('/')} />;
  else if (p === '/item') page = <ItemPage key={key} refId={route.params.get('ref') ?? ''} />;
  else if (p === '/browse') page = <BrowsePage key={key} refId={route.params.get('ref') ?? ''} />;
  else if (p === '/search') page = <SearchPage initial={route.params.get('q') ?? ''} genre={route.params.get('genre') ?? undefined} />;
  else if (p === '/mylist') page = <MyListPage tab={route.params.get('tab') ?? 'list'} />;
  else if (p === '/downloads') page = <DownloadsPage />;
  else if (p === '/requests') page = <RequestsPage key={key} tab={route.params.get('tab') ?? undefined} q={route.params.get('q') ?? undefined} open={route.params.get('open') ?? undefined} />;
  else if (p === '/calendar') page = <CalendarPage />;
  else if (p === '/open') page = <OpenLinkPage key={key} text={route.params.get('url') ?? ''} />;
  else if (p.startsWith('/mix/') && isMixKind(route.parts[1] ?? '')) page = <MixPage key={key} kind={route.parts[1] as MixKind} />;
  else if (p === '/person') page = <PersonPage name={route.params.get('name') ?? ''} src={route.params.get('src') ?? undefined} id={route.params.get('id') ?? undefined} img={route.params.get('img') ?? undefined} />;
  else if (p === '/youtube' && !isKids) page = <YoutubePage params={route.params} />;
  else if (p === '/spotify' && !isKids) page = <SpotifyPage params={route.params} />;
  else if (p === '/podcasts') page = <PodcastsPage initial={route.params.get('q') ?? ''} />;
  else if (p === '/big' && !isKids) page = <BigTitlesPage />;
  else if (p === '/remotes') page = <RemotesPage />;
  else if (p === '/heard') page = <HeardPage />;
  else if (p === '/alarms' && !isKids) page = <AlarmsPage withRef={route.params.get('with') ?? undefined} />;
  else if (p === '/sleep') page = <SleepPage key={key} refId={route.params.get('ref') ?? undefined} />;
  else if (p === '/books') page = <BooksPage />;
  else if (p === '/games') page = <GamesPage />;
  else if (p === '/home-tv') page = <HomeTvPage key={key} id={route.params.get('id') ?? undefined} add={cachedItem(route.params.get('add') ?? '') ?? undefined} />;
  else if (p === '/party') page = <PartyPage />;
  else if (p === '/quiz') page = <QuizPage />;
  else if (p === '/import-playlist' && !isKids) page = <ImportPlaylistPage />;
  else if (p === '/choose') page = <ChoosePage key={key} wishes={route.params.get('from') === 'wishes' && !isKids} />;
  else if (p === '/wishes') page = <WishesPage />;
  else if (p === '/buttons' && !isKids) page = <ButtonsPage key={key} preset={route.params.get('to') ? { title: route.params.get('title') ?? '', to: route.params.get('to')! } : undefined} />;
  else if (p === '/marathon') page = <MarathonPage key={key} refId={route.params.get('ref') ?? undefined} next={route.params.get('after') ?? undefined} />;
  else if (p === '/discover' && !isKids) page = <DiscoverPage />;
  else if (p === '/jukebox' && !isKids) page = <JukeboxPage />;
  else if (p === '/fetches') page = <FetchesPage />;
  else if (p === '/words') page = <WordsPage />;
  else if (p === '/tonight') page = <TonightPage />;
  else if (p === '/week') page = <WeekPage />;
  else if (p === '/challenges' && !isKids) page = <ChallengesPage />;
  else if (p === '/links' && !isKids) page = <LinksPage refId={route.params.get('ref') ?? ''} />;
  else if (p === '/live') page = <LiveTvPage sourceId={route.params.get('source') ?? undefined} />;
  else if (p.startsWith('/settings') && isKids) page = <Home />;
  else if (p.startsWith('/settings')) page = <SettingsPage section={route.parts[1]} params={route.params} />;
  else page = <Home />;
  return { page, fullscreen };
}

function MainApp() {
  const route = useRoute();
  // Page de démarrage choisie dans les réglages (au lancement de l'app seulement)
  useState(() => {
    const start = settingsStore.get().startPage;
    const to = { libraries: '/libraries', mylist: '/mylist', live: '/live', downloads: '/downloads', requests: '/requests' }[start as string];
    if (to && route.path === '/' && !route.params.toString()) navigate(to, true);
  });
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [libsLoading, setLibsLoading] = useState(true);
  const [sources, setSources] = useState<DirectSource[]>([]);
  const [sourcesLoaded, setSourcesLoaded] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const audio = useStore(audioStore, (s) => s.queue.length > 0);

  const refresh = useCallback((force = false) => {
    setLibsLoading(true);
    getSources()
      .then((s) => {
        setSources(s);
        setSourcesLoaded(true);
      })
      .catch(() => setSourcesLoaded(true));
    listLibraries(force)
      .then((l) => {
        setLibraries(l);
        setErrors([...providerErrors.values()]);
      })
      .catch(() => setLibraries([]))
      .finally(() => setLibsLoading(false));
  }, []);

  useEffect(() => {
    if (isKids) return;
    maybeAutoBackup();
    maybeTraktSync();
    maybePlexWatchlist();
    maybeTvSync();
    window.setTimeout(() => void remindMatches().catch(() => {}), 25000);
    return startCloudSync();
  }, []);

  useEffect(() => startRecorder(), []);
  useEffect(() => startRemoteKeys(), []);

  useEffect(() => {
    startScrobbler();
    startAudioDevices();
  }, []);

  // Serveur en veille réveillé par Wake-on-LAN
  useEffect(() => {
    const on = (e: Event) => toast(tr("Réveil de {0}… nouvel essai dans 40 s", [String((e as CustomEvent).detail ?? '')]), 'info', undefined, 6000);
    window.addEventListener('umh-waking', on);
    return () => window.removeEventListener('umh-waking', on);
  }, []);

  // TV : télécommande depuis le téléphone (serveur Wi-Fi), suivie du réglage
  const [, setSetup] = useState(0);
  useEffect(() => {
    const a = startServerWatch();
    const b = startFamily();
    void planDigest().catch(() => {});
    const al = window.setTimeout(() => void refreshAlarms().catch(() => {}), 15_000);
    return () => {
      window.clearTimeout(al);
      a();
      b();
    };
  }, []);
  const phoneRemote = useSettings().phoneRemote;
  useEffect(() => {
    void syncRemoteServer();
  }, [phoneRemote]);

  // Profil enfant : temps de lecture du jour et heure du coucher
  const [lock, setLock] = useState<LockReason | null>(null);
  useEffect(() => startScreenTime(() => audioStore.get().playing || isVideoPlaying(), setLock), []);
  useEffect(() => {
    if (!lock) return;
    audioStore.set((s) => (s.playing ? { ...s, playing: false } : s));
    window.dispatchEvent(new Event('umh-screen-lock'));
  }, [lock]);

  useEffect(() => {
    refresh();
    return onSourcesChanged(() => refresh(true));
  }, [refresh]);

  const ctx = useMemo<AppCtxValue>(() => ({ libraries, libsLoading, sources, sourcesLoaded, errors, refresh }), [libraries, libsLoading, sources, sourcesLoaded, errors, refresh]);

  const p = route.path;
  // Grand écran : la bibliothèque (ou la recherche, Ma liste…) reste à gauche et la fiche s'ouvre à droite
  const panes = useTwoPanes();
  const listRef = useRef<Route | null>(null);
  if (isListPage(p)) listRef.current = route;
  else if (!['/item', '/play', '/read', '/photo', '/game'].includes(p)) listRef.current = null;
  const list = panes && p === '/item' ? listRef.current : null;
  const mainRoute = list ?? route;
  const key = routeKey(mainRoute);
  useEffect(() => {
    document.getElementById('main')?.scrollTo({ top: 0 });
  }, [key]);
  const { page, fullscreen } = renderPage(mainRoute);

  return (
    <AppCtx.Provider value={ctx}>
      {fullscreen ? (
        <ErrorBoundary key={key}>
          <Suspense fallback={<div className="player" />}>{page}</Suspense>
        </ErrorBoundary>
      ) : (
        <Layout
          path={mainRoute.path}
          hasMini={audio}
          pane={
            list && (
              <ErrorBoundary key={routeKey(route)}>
                <Suspense fallback={<PageFallback />}>
                  <ItemPage key={routeKey(route)} refId={route.params.get('ref') ?? ''} />
                </Suspense>
              </ErrorBoundary>
            )
          }
        >
          <ErrorBoundary key={key}>
            <Suspense fallback={<PageFallback />}>
              <div className="page-enter">
                {page}
              </div>
            </Suspense>
          </ErrorBoundary>
        </Layout>
      )}
      <AudioPlayer hidden={fullscreen} />
      <CastHost hidden={fullscreen} />
      <ItemActionsHost />
      <SelectBar page={routeKey(route)} />
      {!isKids && <TogetherHost inPlayer={p === '/play'} />}
      <ScreensaverHost />
      <SyncAskHost />
      {!isKids && <GuestHost />}
      <ShareSheetHost />
      <PlaylistSheetHost />
      {!isKids && <FixItemHost />}
      {!isKids && !fullscreen && <WhatsNewHost />}
      {p === '/' && sources.length > 0 && setupPending() && <SetupGuide onDone={() => setSetup((n) => n + 1)} />}
      {!fullscreen && <UpdateSheet />}
      <Toasts />
      {lock && <ScreenLock reason={lock} onUnlock={() => setLock(null)} />}
    </AppCtx.Provider>
  );
}
