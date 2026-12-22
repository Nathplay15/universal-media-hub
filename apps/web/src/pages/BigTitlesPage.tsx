import { useEffect, useState } from 'react';
import { getSources, providerFor } from '../direct/engine';
import type { SizedItem } from '../direct/types';
import { fmtBytes } from '../lib/downloads';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { tr } from '../i18n';

/** Titres jamais regardés par ce compte, du plus lourd au plus léger : par où commencer pour faire de la place */
export default function BigTitlesPage() {
  const [list, setList] = useState<SizedItem[] | null>(null);
  const [read, setRead] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    void (async () => {
      const out: SizedItem[] = [];
      for (const s of await getSources()) {
        if (!s.enabled) continue;
        const p = await providerFor(s.id).catch(() => null);
        if (!p?.unwatchedSizes) continue;
        await p.unwatchedSizes((n) => !off && setRead(n)).then((l) => out.push(...l)).catch((e: Error) => !off && setErr(e.message));
      }
      if (!off) setList(out.sort((a, b) => b.bytes - a.bytes));
    })();
    return () => {
      off = true;
    };
  }, []);
  const total = list?.reduce((a, x) => a + x.bytes, 0) ?? 0;
  return (
    <div className="page">
      <TopBar back title={tr("Titres lourds jamais vus")} />
      <div className="page-head"><h1 className="page-title">{tr("Titres lourds jamais vus")}</h1><p className="page-sub">{list ? tr("{0} à eux tous. Rien n'est supprimé d'ici : la suppression se fait sur ton serveur.", [fmtBytes(total)]) : tr("Lecture des bibliothèques… {0} titres", [read])}</p></div>
      {!list && <div className="center" style={{ padding: 40 }}><div className="spinner" /></div>}
      {list?.length === 0 && <Empty icon="check-circle" title={tr("Rien à signaler")} text={err || tr("Il faut un serveur Jellyfin, Emby ou Plex avec des titres non vus.")} />}
      {list?.slice(0, 200).map((x) => (
        <button key={x.item.id} className="list-item" onClick={() => navigate(routes.item(x.item.id))}>
          <div className="list-thumb"><Img src={x.item.poster} fallback={<Icon name="film" size={20} />} /></div>
          <div className="list-body">
            <div className="list-title">{x.item.title}</div>
            <div className="list-sub">{[x.item.year, x.count ? tr("{0} épisodes non vus", [x.count]) : x.item.mediaInfo?.resolution].filter(Boolean).join(' · ')}</div>
          </div>
          <b style={{ whiteSpace: 'nowrap' }}>{fmtBytes(x.bytes)}</b>
        </button>
      ))}
      <div style={{ height: 40 }} />
    </div>
  );
}
