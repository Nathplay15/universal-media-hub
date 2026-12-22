import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getChildren, listItems, listLibraries } from '../direct/engine';
import { catalog } from '../lib/catalog';
import { buildChallenges, type SagaInfo } from '../lib/challenges';
import { groupVersions } from '../lib/dupes';
import { historyStore, useStore } from '../lib/store';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Row } from '../ui/Row';
import { SkeletonList } from '../ui/Skeleton';
import { tr } from '../i18n';

/** Collections des serveurs (60 au plus) avec leurs films */
async function sagas(): Promise<SagaInfo[]> {
  const libs = (await listLibraries()).filter((l) => l.type === 'collection');
  const lists = await Promise.all(libs.map((l) => listItems(l.provider, l.id, { limit: 60 }).then((r) => r.items.filter((i) => i.type === 'collection')).catch(() => [] as MediaItem[])));
  const all = lists.flat().slice(0, 60);
  const out: SagaInfo[] = [];
  for (let i = 0; i < all.length; i += 6) out.push(...(await Promise.all(all.slice(i, i + 6).map(async (item) => ({ item, parts: await getChildren(item.id).catch(() => [] as MediaItem[]) })))));
  return out;
}

export default function ChallengesPage() {
  const [all, setAll] = useState<MediaItem[] | null>(null);
  const [cols, setCols] = useState<SagaInfo[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const history = useStore(historyStore);
  useEffect(() => {
    let off = false;
    void catalog().then((l) => !off && setAll(groupVersions(l))).catch(() => !off && setAll([]));
    void sagas().then((s) => !off && setCols(s)).catch(() => {});
    return () => {
      off = true;
    };
  }, []);
  const list = useMemo(() => {
    if (!all) return [];
    const year = new Date().getFullYear();
    const movies = Object.values(history).filter((e) => e.watched && e.item.type === 'movie' && e.updatedAt.startsWith(String(year))).length;
    return buildChallenges(all, cols, { movies, year });
  }, [all, cols, history]);
  const done = list.filter((c) => c.seen >= c.goal).length;
  return (
    <div className="page">
      <TopBar back title={tr("Défis")} />
      <h1 className="page-title">{tr("Défis")}</h1>
      <p className="page-sub">{all ? tr("{0} terminés sur {1}. Tout avance tout seul avec ce que tu regardes ; touche un défi pour des idées.", [done, list.length]) : tr("Lecture des bibliothèques…")}</p>
      {!all && <SkeletonList count={5} />}
      <div className="challenges">
        {list.map((c) => {
          const ok = c.seen >= c.goal;
          return (
            <div key={c.id} className={ok ? 'ok' : ''}>
              <button className="challenge" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                <span className="news-ico"><Icon name={ok ? 'check' : c.icon} size={20} /></span>
                <span className="b">
                  <b>{c.title}</b>
                  <span className="saga-bar"><span style={{ width: `${(c.seen / c.goal) * 100}%` }} /></span>
                </span>
                <span className="n">{c.seen}/{c.goal}</span>
              </button>
              {open === c.id && (c.next.length && !ok ? <Row title={tr("Pour avancer")} items={c.next} shape="poster" /> : <p className="page-sub" style={{ padding: '8px var(--pad)' }}>{ok ? tr("Défi terminé, bravo !") : tr("Rien de non vu à te proposer.")}</p>)}
            </div>
          );
        })}
      </div>
      <div style={{ height: 30 }} />
    </div>
  );
}
