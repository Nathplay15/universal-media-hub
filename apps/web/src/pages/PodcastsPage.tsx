import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getSources, listItems, saveSource } from '../direct/engine';
import { probePodcastFeed, searchPodcasts, topPodcasts, type PodcastSearchResult } from '../direct/providers/online';
import { useApp } from '../App';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Card } from '../ui/Card';
import { SkeletonList } from '../ui/Skeleton';
import { toast } from '../ui/toast';
import { haptic } from '../lib/theme';
import { tr } from '../i18n';

/** Catégories Apple Podcasts */
const GENRES: [number, string][] = [
  [0, "Tendances"], [1489, "Actualités"], [1324, "Société et culture"], [1303, "Humour"], [1487, "Histoire"], [1533, "Sciences"], [1318, "Technologie"],
  [1488, "Faits divers"], [1545, "Sport"], [1321, "Économie"], [1301, "Arts"], [1309, "Cinéma et séries"], [1304, "Éducation"], [1512, "Santé et bien-être"],
  [1305, "Enfants et famille"], [1310, "Musique"], [1483, "Fiction"],
];

const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s.trim());

/** Ajoute un flux à la source Podcasts (créée au besoin). */
export async function subscribePodcast(feedUrl: string): Promise<boolean> {
  const list = await getSources();
  let src = list.find((x) => x.type === 'podcast');
  if (!src) src = { id: `podcast-${Date.now().toString(36)}`, type: 'podcast', name: tr("Podcasts"), enabled: true, urls: [] };
  if ((src.urls ?? []).includes(feedUrl)) return false;
  await saveSource({ ...src, enabled: true, urls: [...(src.urls ?? []), feedUrl] });
  return true;
}

async function unsubscribePodcast(feedUrl: string): Promise<void> {
  const src = (await getSources()).find((x) => x.type === 'podcast' && x.urls?.includes(feedUrl));
  if (src) await saveSource({ ...src, urls: (src.urls ?? []).filter((u) => u !== feedUrl) });
}

function Result({ p, on, onSub }: { p: PodcastSearchResult; on: boolean; onSub: (p: PodcastSearchResult) => void }) {
  return (
    <div className="list-item">
      <div className="list-thumb sq"><Img src={p.artwork} fallback={<Icon name="podcast" size={20} />} /></div>
      <div className="list-body">
        <div className="list-title">{p.title}</div>
        <div className="list-sub">{p.author}{p.genre ? ` · ${p.genre}` : ''}</div>
      </div>
      <button className={`btn btn-sm ${on ? 'btn-soft' : 'btn-accent'}`} disabled={on} onClick={() => onSub(p)}>
        {on ? <><Icon name="check" size={16} /> {tr("Abonné")}</> : <><Icon name="plus" size={16} /> {tr("S'abonner")}</>}
      </button>
    </div>
  );
}

export default function PodcastsPage({ initial = '' }: { initial?: string }) {
  const { refresh } = useApp();
  const [q, setQ] = useState(initial);
  const [res, setRes] = useState<PodcastSearchResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [genre, setGenre] = useState(0);
  const [top, setTop] = useState<PodcastSearchResult[] | null>(null);
  const [subs, setSubs] = useState<string[]>([]);
  const [mine, setMine] = useState<MediaItem[] | null>(null);
  const [manage, setManage] = useState(false);

  const loadMine = async () => {
    const src = (await getSources()).filter((x) => x.type === 'podcast');
    setSubs(src.flatMap((x) => x.urls ?? []));
    const shows = await Promise.all(src.map((s) => listItems(s.id, 'podcasts', { limit: 500 }).then((r) => r.items).catch(() => [])));
    setMine(shows.flat());
  };
  useEffect(() => {
    void loadMine();
  }, []);

  useEffect(() => {
    setTop(null);
    topPodcasts(genre || undefined).then(setTop).catch(() => setTop([]));
  }, [genre]);

  const term = q.trim();
  useEffect(() => {
    if (term.length < 2 || isUrl(term)) {
      setRes(null);
      return;
    }
    const t = window.setTimeout(() => {
      setBusy(true);
      searchPodcasts(term)
        .then(setRes)
        .catch((e: Error) => toast(e.message, 'err'))
        .finally(() => setBusy(false));
    }, 400);
    return () => window.clearTimeout(t);
  }, [term]);

  const subscribe = async (p: PodcastSearchResult) => {
    try {
      if (await subscribePodcast(p.feedUrl)) {
        setSubs((s) => [...s, p.feedUrl]);
        refresh(true);
        haptic(15);
        toast(tr("Abonné à {0}", [p.title]), 'ok');
        void loadMine();
      }
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  const addUrl = async () => {
    setBusy(true);
    try {
      const p = await probePodcastFeed(term);
      await subscribe(p);
      setQ('');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (it: MediaItem) => {
    const url = it.extra?.feedUrl as string | undefined;
    if (!url || !confirm(tr("Se désabonner de « {0} » ?", [it.title]))) return;
    await unsubscribePodcast(url);
    refresh(true);
    toast(tr("Désabonné de {0}", [it.title]), 'info');
    void loadMine();
  };

  return (
    <div className="page">
      <TopBar back title={tr("Podcasts")} />
      <div className="page-head">
        <h1 className="page-title">{tr("Podcasts")}</h1>
      </div>
      <div>
        <div className="searchbar" style={{ height: 46, marginBottom: 12 }}>
          <Icon name="search" size={20} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chercher un podcast ou coller un lien RSS")} enterKeyHint="search" onKeyDown={(e) => e.key === 'Enter' && isUrl(term) && void addUrl()} />
          {busy && <div className="spinner sm" />}
          {q && <button className="icon-btn" onClick={() => setQ('')} aria-label={tr("Effacer")}><Icon name="x" size={18} /></button>}
        </div>
      </div>

      {isUrl(term) && (
        <div className="list-item">
          <div className="list-thumb sq"><Icon name="link" size={20} /></div>
          <div className="list-body">
            <div className="list-title">{tr("Flux RSS")}</div>
            <div className="list-sub">{term}</div>
          </div>
          <button className="btn btn-sm btn-accent" disabled={busy} onClick={() => void addUrl()}><Icon name="plus" size={16} /> {tr("S'abonner")}</button>
        </div>
      )}

      {res && (
        <div className="list">
          {res.length === 0 && <p className="page-sub" style={{ padding: '0 var(--pad)' }}>{tr("Aucun résultat.")}</p>}
          {res.map((p) => <Result key={p.feedUrl} p={p} on={subs.includes(p.feedUrl)} onSub={(x) => void subscribe(x)} />)}
        </div>
      )}

      {!term && (
        <>
          {mine && mine.length > 0 && (
            <section className="section">
              <div className="section-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 var(--pad)' }}>
                <h2 className="section-title">{tr("Mes podcasts")}</h2>
                <button className="btn btn-sm btn-soft" onClick={() => setManage(!manage)}>{manage ? tr("Terminé") : tr("Gérer")}</button>
              </div>
              {manage ? (
                <div className="list">
                  {mine.map((it) => (
                    <div key={it.id} className="list-item">
                      <div className="list-thumb sq"><Img src={it.poster} fallback={<Icon name="podcast" size={20} />} /></div>
                      <div className="list-body"><div className="list-title">{it.title}</div><div className="list-sub">{it.artist}</div></div>
                      <button className="icon-btn" onClick={() => void remove(it)} aria-label={tr("Se désabonner")}><Icon name="trash" size={19} /></button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="row-scroll" style={{ display: 'flex', gap: 12, overflowX: 'auto', padding: '4px var(--pad) 8px' }}>
                  {mine.map((it) => <div key={it.id} style={{ width: 132, flex: 'none' }}><Card it={it} shape="square" onPress={() => navigate(routes.item(it.id))} /></div>)}
                </div>
              )}
            </section>
          )}
          <section className="section">
            <h2 className="section-title" style={{ padding: '0 var(--pad)' }}>{tr("Les plus écoutés")}</h2>
            <div className="chip-row" style={{ margin: '10px 0' }}>
              {GENRES.map(([id, label]) => <button key={id} className={`chip ${genre === id ? 'active' : ''}`} onClick={() => setGenre(id)}>{tr(label)}</button>)}
            </div>
            {!top && <SkeletonList count={8} />}
            {top && top.length === 0 && <p className="page-sub" style={{ padding: '0 var(--pad)' }}>{tr("Classement indisponible pour le moment : cherche un podcast par son nom.")}</p>}
            <div className="list">{top?.map((p, i) => <Result key={p.feedUrl} p={{ ...p, author: `${i + 1}. ${p.author}` }} on={subs.includes(p.feedUrl)} onSub={(x) => void subscribe({ ...x, author: p.author })} />)}</div>
          </section>
        </>
      )}
      <div style={{ height: 40 }} />
    </div>
  );
}
