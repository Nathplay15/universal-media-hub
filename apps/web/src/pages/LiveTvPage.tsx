import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { useApp } from '../App';
import { genres as loadGenres, listItems } from '../direct/engine';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Empty, Notice } from '../ui/Empty';
import { SkeletonList } from '../ui/Skeleton';
import { usePress } from '../ui/Card';
import { favoritesStore, useStore } from '../lib/store';
import { tr } from '../i18n';

function Channel({ it }: { it: MediaItem }) {
  const press = usePress(it, () => navigate(routes.play(it.id)));
  const now = it.extra?.nowTitle as string | undefined;
  const next = it.extra?.nextTitle as string | undefined;
  return (
    <button className="tv-row" {...press}>
      <span className="tv-num">{it.channelNumber ?? ''}</span>
      <span className="tv-logo"><Img src={it.poster} fallback={<span>{it.title.slice(0, 3).toUpperCase()}</span>} /></span>
      <span className="tv-now">
        <div className="c">{it.title}</div>
        {now ? <div className="p">{now}{next ? <span className="muted"> {tr("· puis")} {next}</span> : null}</div> : <div className="p muted">{it.genres?.[0] ?? tr("En direct")}</div>}
        {it.progress !== undefined && <div className="bar"><div style={{ width: `${Math.min(100, it.progress * 100)}%` }} /></div>}
      </span>
      {it.favorite && <Icon name="bookmark-fill" size={16} style={{ color: 'var(--accent-2)' }} />}
    </button>
  );
}

export default function LiveTvPage({ sourceId }: { sourceId?: string }) {
  const { sources } = useApp();
  const iptv = sources.filter((s) => s.type === 'iptv' && s.enabled);
  const [src, setSrc] = useState<string | undefined>(sourceId);
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [group, setGroup] = useState<string | undefined>();
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const favs = useStore(favoritesStore);

  useEffect(() => {
    if (!src && iptv[0]) setSrc(iptv[0].id);
  }, [iptv, src]);

  useEffect(() => {
    if (!src) return;
    setItems(null);
    setError(null);
    listItems(src, 'live', { limit: 20000 })
      .then((r) => setItems(r.items))
      .catch((e: Error) => setError(e.message));
    loadGenres(src, 'live').then(setGroups).catch(() => {});
  }, [src]);

  const filtered = useMemo(() => {
    let list = items ?? [];
    if (group === '__fav') list = list.filter((i) => favs[i.id]);
    else if (group) list = list.filter((i) => i.genres?.includes(group));
    if (q) {
      const ql = q.toLowerCase();
      list = list.filter((i) => i.title.toLowerCase().includes(ql) || String(i.extra?.nowTitle ?? '').toLowerCase().includes(ql));
    }
    return list.slice(0, 600);
  }, [items, group, q, favs]);

  if (!iptv.length) {
    return (
      <div>
        <TopBar back title={tr("TV en direct")} />
        <Empty icon="live" title={tr("Aucune source TV")} text={tr("Ajoute une playlist M3U ou un compte Xtream pour regarder la télévision en direct, avec guide des programmes.")}>
          <button className="btn btn-accent" onClick={() => navigate(routes.settings('add') + '?type=iptv')}><Icon name="plus" size={18} /> {tr("Ajouter une source TV")}</button>
        </Empty>
      </div>
    );
  }

  return (
    <div>
      <TopBar back title={tr("TV en direct")} />
      <h1 className="page-title">{tr("TV en direct")}</h1>
      {iptv.length > 1 && (
        <div className="chip-row" style={{ marginTop: 10 }}>
          {iptv.map((s) => <button key={s.id} className={`chip ${src === s.id ? 'active' : ''}`} onClick={() => setSrc(s.id)}>{s.name}</button>)}
        </div>
      )}
      <div className="searchbar" style={{ marginTop: 12, height: 46 }}>
        <Icon name="search" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chaîne ou programme…")} />
      </div>
      <div className="chip-row" style={{ marginTop: 12, marginBottom: 8 }}>
        <button className={`chip ${!group ? 'active' : ''}`} onClick={() => setGroup(undefined)}>{tr("Toutes ·")} {items?.length ?? '…'}</button>
        <button className={`chip ${group === '__fav' ? 'active' : ''}`} onClick={() => setGroup('__fav')}><Icon name="bookmark" size={14} /> Favorites</button>
        {groups.slice(0, 80).map((g) => <button key={g} className={`chip ${group === g ? 'active' : ''}`} onClick={() => setGroup(g)}>{g}</button>)}
      </div>
      {error && <Notice>{error}</Notice>}
      {!items && !error && <SkeletonList count={12} />}
      {items && filtered.length === 0 && <Empty icon="live" title={tr("Aucune chaîne")} text={group === '__fav' ? tr("Appuie longuement sur une chaîne pour l'ajouter à tes favorites.") : tr("Aucune chaîne ne correspond.")} />}
      <div>{filtered.map((it) => <Channel key={it.id} it={it} />)}</div>
    </div>
  );
}
