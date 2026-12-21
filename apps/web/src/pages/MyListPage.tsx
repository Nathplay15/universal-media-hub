import { useEffect, useMemo, useState } from 'react';
import { decorate } from '../direct/engine';
import { clearHistory, favoritesStore, historyStore, settingsStore, useStore } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { traktWatchlist, type TraktEntry } from '../lib/trakt';
import { fmtDuration, relDate } from '../lib/format';
import { TopBar } from '../ui/Layout';
import { Card, shapeFor } from '../ui/Card';
import { ListRow } from '../ui/ListRow';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';
import { StatsView } from '../ui/StatsView';

function TraktList() {
  const [l, setL] = useState<TraktEntry[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    traktWatchlist().then(setL).catch((e: Error) => setErr(e.message));
  }, []);
  if (err) return <Empty icon="alert" title={tr("Trakt indisponible")} text={err} />;
  if (!l) return <div className="center" style={{ padding: 50 }}><div className="spinner" /></div>;
  if (!l.length) return <Empty icon="bookmark" title={tr("Liste de suivi Trakt vide")} text={tr("Ajoute des films et séries à ta liste de suivi sur trakt.tv : ils apparaîtront ici.")} />;
  return (
    <div className="list" style={{ marginTop: 14 }}>
      {l.map((e) => (
        <button key={`${e.type}${e.title}${e.year}`} className="list-item" onClick={() => navigate(routes.search(e.title))}>
          <div className="list-thumb"><Icon name={e.type === 'show' ? 'tv' : 'film'} size={20} /></div>
          <div className="list-body">
            <div className="list-title">{e.title}</div>
            <div className="list-sub">{[e.type === 'show' ? tr("Série") : tr("Film"), e.year].filter(Boolean).join(' · ')}</div>
          </div>
          <Icon name="search" size={18} />
        </button>
      ))}
    </div>
  );
}

export default function MyListPage({ tab }: { tab: string }) {
  const favs = useStore(favoritesStore);
  const history = useStore(historyStore);
  const list = useMemo(() => Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt)).map((f) => decorate(f.item)), [favs]);
  const hist = useMemo(() => Object.values(history).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [history]);
  const set = (t: string) => navigate(`/mylist?tab=${t}`, true);
  const trakt = useStore(settingsStore, (x) => !!(x.traktToken && x.traktClientId));

  return (
    <div>
      <TopBar title={tr("Ma liste")} />
      <h1 className="page-title">{tr("Ma liste")}</h1>
      <div className="page-pad" style={{ marginTop: 12 }}>
        <div className="segmented">
          <button className={tab === 'list' ? 'active' : ''} onClick={() => set('list')}>{tr("À regarder ·")} {list.length}</button>
          <button className={tab === 'history' ? 'active' : ''} onClick={() => set('history')}>{tr("Historique")}</button>
          <button className={tab === 'stats' ? 'active' : ''} onClick={() => set('stats')}>{tr("Stats")}</button>
          {trakt && <button className={tab === 'trakt' ? 'active' : ''} onClick={() => set('trakt')}>Trakt</button>}
        </div>
      </div>

      {tab === 'list' && (
        list.length ? (
          <div className="grid" style={{ marginTop: 18 }}>
            {list.map((it) => <Card key={it.id} it={it} shape={shapeFor(it) === 'landscape' ? 'poster' : shapeFor(it)} />)}
          </div>
        ) : (
          <Empty icon="bookmark" title={tr("Ta liste est vide")} text={tr("Ajoute des films, séries, albums ou chaînes avec l'icône signet ou un appui long sur une affiche. Ils sont synchronisés avec les favoris Jellyfin et Navidrome.")} />
        )
      )}

      {tab === 'history' && (
        hist.length ? (
          <>
            <div className="toolbar">
              <span className="page-sub" style={{ padding: 0 }}>{hist.length} {tr("élément(s)")}</span>
              <span className="grow" />
              <button className="btn btn-sm btn-soft" onClick={() => { if (confirm(tr("Effacer tout l'historique de lecture local ?"))) { clearHistory(); toast(tr("Historique effacé"), 'ok'); } }}>
                <Icon name="trash" size={16} /> {tr("Effacer")}
              </button>
            </div>
            <div className="list">
              {hist.map((e) => (
                <ListRow key={e.ref} it={decorate({ ...e.item, progress: e.duration ? e.position / e.duration : undefined })} right={<span>{relDate(e.updatedAt)}</span>} />
              ))}
            </div>
          </>
        ) : (
          <Empty icon="history" title={tr("Aucun historique")} text={tr("Ce que tu regardes et écoutes apparaîtra ici.")} />
        )
      )}

      {tab === 'stats' && <StatsView />}
      {tab === 'trakt' && trakt && <TraktList />}
    </div>
  );
}
