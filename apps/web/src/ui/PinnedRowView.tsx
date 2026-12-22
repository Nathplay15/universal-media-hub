import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { listItems } from '../direct/engine';
import type { PinnedRow } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { Row } from './Row';
import { tr } from '../i18n';

const memo = new Map<string, { at: number; items: MediaItem[] }>();

/** Rangée d'accueil épinglée depuis une bibliothèque filtrée */
export function PinnedRowView({ row }: { row: PinnedRow }) {
  const [items, setItems] = useState<MediaItem[]>(memo.get(row.id)?.items ?? []);
  useEffect(() => {
    const m = memo.get(row.id);
    // Tri au hasard : nouvelle sélection à chaque ouverture ; sinon 10 min de cache
    if (m && row.sort !== 'random' && Date.now() - m.at < 10 * 60_000) return;
    let off = false;
    void listItems(row.provider, row.libId, { limit: 24, sort: row.sort, order: row.order, filter: row.filter, genre: row.genre })
      .then((r) => {
        memo.set(row.id, { at: Date.now(), items: r.items });
        if (!off) setItems(r.items);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Row title={row.title} items={items} more={{ label: tr("Tout voir"), onClick: () => navigate(routes.library(row.provider, row.libId)) }} />;
}
