import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { listItems } from '../direct/engine';
import { notePhotos, openPhoto } from '../lib/photos';
import { locale, tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Card } from '../ui/Card';
import { Empty, Notice } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { SkeletonGrid } from '../ui/Skeleton';

/** Gardée d'une visite à l'autre : revenir d'une photo ne recharge pas tout */
let kept: { key: string; items: MediaItem[]; total: number } | null = null;

/** Toutes les photos, mois par mois, chargées au fil du défilement */
export default function PhotosPage({ provider, libId, title }: { provider: string; libId: string; title: string }) {
  const key = `${provider}:${libId}`;
  const [items, setItems] = useState<MediaItem[]>(kept?.key === key ? kept.items : []);
  const [total, setTotal] = useState(kept?.key === key ? kept.total : Infinity);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const have = useRef(items);
  have.current = items;
  const more = async () => {
    if (busy.current || have.current.length >= total) return;
    busy.current = true;
    try {
      const r = await listItems(provider, libId, { offset: have.current.length });
      const all = [...new Map([...have.current, ...r.items].map((i) => [i.id, i])).values()];
      kept = { key, items: all, total: r.items.length ? r.total : all.length };
      setItems(all);
      setTotal(kept.total);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
    }
  };
  useEffect(() => {
    // Premier chargement : la fin de la page est encore loin, derrière les cases d'attente
    if (!have.current.length) void more();
    const el = end.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && void more(), { rootMargin: '1200px' });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, total]);
  useEffect(() => notePhotos(items), [items]);
  const months = useMemo(() => {
    const m = new Map<string, MediaItem[]>();
    for (const i of items) {
      const d = new Date(String(i.extra?.takenAt ?? i.dateAdded ?? ''));
      const k = Number.isNaN(+d) ? tr("Sans date") : d.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
      (m.get(k) ?? m.set(k, []).get(k)!).push(i);
    }
    return [...m];
  }, [items]);
  const first = items.find((i) => i.type === 'photo');
  return (
    <div>
      <TopBar back title={title} right={first && <button className="icon-btn" onClick={() => openPhoto(first.id, true)} aria-label={tr("Diaporama")}><Icon name="play" size={20} /></button>} />
      <h1 className="page-title">{title}</h1>
      {error && <Notice>{error}</Notice>}
      {!items.length && !error && total > 0 && <SkeletonGrid />}
      {!items.length && total === 0 && <Empty icon="image" title={tr("Aucune photo")} />}
      {months.map(([m, l]) => (
        <section key={m} className="photo-month">
          <h2>{m}</h2>
          <div className="photo-grid">{l.map((i) => <Card key={i.id} it={i} shape="square" hideTitle />)}</div>
        </section>
      ))}
      <div ref={end} style={{ height: 40 }}>{items.length > 0 && items.length < total && <div className="center"><div className="spinner" /></div>}</div>
    </div>
  );
}
