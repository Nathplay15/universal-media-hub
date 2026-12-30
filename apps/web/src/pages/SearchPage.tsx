import { SeerrRow } from '../ui/SeerrRow';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { search } from '../direct/engine';
import { isPlain, parsePlain } from '../lib/plainSearch';
import { groupVersions } from '../lib/dupes';
import { PlainResults } from '../ui/PlainResults';
import { pushRecentSearch, recentSearchStore, useSettings, useStore } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Row } from '../ui/Row';
import { Empty } from '../ui/Empty';
import { SkeletonRow } from '../ui/Skeleton';
import { useApp } from '../App';
import { LibTile } from './Libraries';
import { tr } from '../i18n';
import { isKids } from '../lib/profiles';
import { askParent } from '../lib/kidAsks';
import { toast } from '../ui/toast';
import { Capacitor } from '@capacitor/core';
import { Voice } from '../plugins';
import { parseVoice } from '../lib/voiceCmd';
import { runVoice } from '../lib/voice';

const GROUPS: { key: string; label: string; types: string[]; shape?: 'poster' | 'landscape' | 'square' | 'circle' }[] = [
  { key: 'movie', label: tr("Films"), types: ['movie'] },
  { key: 'show', label: tr("Séries"), types: ['show', 'season'] },
  { key: 'episode', label: tr("Épisodes"), types: ['episode'], shape: 'landscape' },
  { key: 'collection', label: tr("Collections"), types: ['collection'] },
  { key: 'artist', label: tr("Artistes"), types: ['artist'], shape: 'circle' },
  { key: 'album', label: tr("Albums"), types: ['album', 'playlist'], shape: 'square' },
  { key: 'track', label: tr("Titres"), types: ['track'], shape: 'square' },
  { key: 'book', label: tr("Livres audio"), types: ['book'], shape: 'square' },
  { key: 'comic', label: tr("Livres et BD"), types: ['comic'] },
  { key: 'game', label: tr("Jeux"), types: ['game'] },
  { key: 'podcast', label: tr("Podcasts"), types: ['podcast'], shape: 'square' },
  { key: 'channel', label: tr("Chaînes"), types: ['channel'], shape: 'square' },
  { key: 'file', label: tr("Fichiers & dossiers"), types: ['video', 'folder'] },
];

export default function SearchPage({ initial }: { initial: string; genre?: string }) {
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<MediaItem[] | null>(null);
  const [pending, setPending] = useState(0);
  const [filter, setFilter] = useState<string>('all');
  const [src, setSrc] = useState<string>('all');
  const [seerrQ, setSeerrQ] = useState('');
  const recent = useStore(recentSearchStore);
  const { libraries, sources } = useApp();
  const hasSeerr = sources.some((x) => x.type === 'jellyseerr' && x.enabled);
  const input = useRef<HTMLInputElement>(null);
  // Recherche vocale : reconnaissance de la parole d'Android (Google), si l'appareil en a une
  const [voice, setVoice] = useState(false);
  /** « Mets Arte » lance la chaîne ; tout ce qui n'est pas une commande est cherché */
  const listen = () =>
    Voice.listen({ lang: navigator.language, prompt: tr("Que veux-tu regarder ?") })
      .then((r) => {
        if (!r.text) return;
        const c = parseVoice(r.text);
        if (c.do === 'search') setQ(c.what);
        else return runVoice(c).catch((e: Error) => toast(e.message, 'err'));
      })
      .catch(() => setVoice(false));
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Voice')) return;
    void Voice.available()
      .then((r) => {
        setVoice(r.available);
        // Arrivée par la touche micro de la télécommande : on écoute tout de suite
        if (r.available && /[?&]voice=1/.test(window.location.hash))
          void listen();
      })
      .catch(() => {});
  }, []);
  const gen = useRef(0);

  useEffect(() => {
    if (!initial) input.current?.focus();
  }, [initial]);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults(null);
      setPending(0);
      return;
    }
    const my = ++gen.current;
    const t = window.setTimeout(() => {
      setSeerrQ(query);
      setResults(null);
      setPending(1);
      void search(query, 40, (partial, left) => {
        if (my !== gen.current) return;
        setResults(partial);
        setPending(left);
      }).then((all) => {
        if (my !== gen.current) return;
        setResults(all);
        setPending(0);
        pushRecentSearch(query);
        window.history.replaceState(null, '', `#${routes.search(query)}`);
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [q]);

  // Sources présentes dans les résultats (filtre par serveur)
  const srcCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of results ?? []) m.set(r.provider, (m.get(r.provider) ?? 0) + 1);
    return [...m].map(([id, n]) => ({ id, n, name: sources.find((x) => x.id === id)?.name ?? id }));
  }, [results, sources]);
  const srcOn = src !== 'all' && srcCounts.some((x) => x.id === src);

  const dupes = useSettings().groupDuplicates;
  const grouped = useMemo(() => {
    if (!results) return [];
    const list = srcOn ? results.filter((r) => r.provider === src) : dupes ? groupVersions(results) : results;
    const ql = q.trim().toLowerCase();
    const score = (i: MediaItem) => (i.title.toLowerCase() === ql ? 0 : i.title.toLowerCase().startsWith(ql) ? 1 : 2);
    return GROUPS.map((g) => ({ ...g, items: list.filter((r) => g.types.includes(r.type)).sort((a, b) => score(a) - score(b)) })).filter((g) => g.items.length);
  }, [results, q, src, srcOn, dupes]);

  const shown = filter === 'all' ? grouped : grouped.filter((g) => g.key === filter);

  return (
    <div>
      <TopBar title={tr("Rechercher")} />
      <div className="searchbar" style={{ marginTop: 4 }}>
        <Icon name="search" size={20} />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr("Films, séries, acteurs, musique, chaînes…")}
          enterKeyHint="search"
          autoCapitalize="off"
          autoCorrect="off"
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        {pending > 0 && <div className="spinner sm" />}
        {q && <button className="icon-btn" style={{ width: 34, height: 34 }} onClick={() => { setQ(''); input.current?.focus(); }} aria-label={tr("Effacer")}><Icon name="x" size={18} /></button>}
        {voice && !q && (
          <button
            className="icon-btn"
            style={{ width: 34, height: 34 }}
            aria-label={tr("Recherche vocale")}
            onClick={() => void listen()}
          >
            <Icon name="mic" size={19} />
          </button>
        )}
      </div>

      {srcCounts.length > 1 && (
        <div className="chip-row" style={{ marginTop: 14 }}>
          <button className={`chip ${!srcOn ? 'active' : ''}`} onClick={() => setSrc('all')}><Icon name="server" size={14} /> {tr("Toutes les sources")}</button>
          {srcCounts.map((x) => (
            <button key={x.id} className={`chip ${src === x.id ? 'active' : ''}`} onClick={() => setSrc(src === x.id ? 'all' : x.id)}>{x.name} · {x.n}</button>
          ))}
        </div>
      )}
      {grouped.length > 1 && (
        <div className="chip-row" style={{ marginTop: srcCounts.length > 1 ? 8 : 14 }}>
          <button className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>{tr("Tout ·")} {grouped.reduce((n, g) => n + g.items.length, 0)}</button>
          {grouped.map((g) => (
            <button key={g.key} className={`chip ${filter === g.key ? 'active' : ''}`} onClick={() => setFilter(g.key)}>{g.label} · {g.items.length}</button>
          ))}
        </div>
      )}

      {!q.trim() && (
        <>
          {recent.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2 className="section-title">{tr("Recherches récentes")}</h2>
                <button className="section-more" onClick={() => recentSearchStore.set([])}>{tr("Effacer")}</button>
              </div>
              {recent.map((r) => (
                <button key={r} className="recent" onClick={() => setQ(r)}>
                  <Icon name="history" size={18} /> {r}
                </button>
              ))}
            </section>
          )}
          {libraries.length > 0 && (
            <section className="section">
              <div className="section-head"><h2 className="section-title">{tr("Parcourir")}</h2></div>
              <div className="lib-tiles">
                {libraries.slice(0, 12).map((l) => <LibTile key={`${l.provider}:${l.id}`} lib={l} />)}
              </div>
            </section>
          )}
        </>
      )}

      {seerrQ && q.trim().length >= 2 && <PlainResults text={seerrQ} />}
      {q.trim().length >= 2 && !results && <><SkeletonRow /><SkeletonRow shape="landscape" count={4} /></>}
      {hasSeerr && q.trim().length >= 2 && seerrQ && (filter === 'all' || filter === 'seerr') && (
        <SeerrRow key={seerrQ} title={tr("À demander")} sub="Seerr" load={(c) => c.search(seerrQ)} deps={[seerrQ]} />
      )}
      {results && results.length === 0 && pending === 0 && !isPlain(parsePlain(q)) && (
        <Empty icon="search" title={tr("Aucun résultat")} text={tr("Rien trouvé pour « {0} » dans tes sources. Vérifie l'orthographe ou essaie un autre mot.", [q.trim()])}>
          {isKids && (
            <button className="btn btn-accent" onClick={() => toast(askParent(q) ? tr("C'est noté ! Un parent verra ta demande.") : tr("Tu l'as déjà demandé"), 'ok')}>
              <Icon name="sparkles" size={18} /> {tr("Demander à un parent")}
            </button>
          )}
          {hasSeerr && !isKids && (
            <button className="btn btn-accent" onClick={() => navigate(`/requests?tab=search&q=${encodeURIComponent(q.trim())}`)}>
              <Icon name="sparkles" size={18} /> {tr("Demander via Jellyseerr")}
            </button>
          )}
        </Empty>
      )}
      {shown.map((g) => (
        <Row key={g.key} title={g.label} sub={`${g.items.length}`} items={g.items} shape={g.shape} />
      ))}
      {q.trim().length >= 2 && (results || pending === 0) && !isPlain(parsePlain(q)) && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
          <button className="btn btn-soft btn-sm" onClick={() => navigate(`/podcasts?q=${encodeURIComponent(q.trim())}`)}><Icon name="podcast" size={16} /> {tr("Chercher « {0} » dans les podcasts", [q.trim()])}</button>
        </div>
      )}
      {results && results.length > 0 && <p className="page-sub" style={{ marginTop: 24, textAlign: 'center' }}>{tr("Astuce : appuie longuement sur un résultat pour plus d'actions.")}</p>}
      <div style={{ height: 20 }} />
    </div>
  );
}
