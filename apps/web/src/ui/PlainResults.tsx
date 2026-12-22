import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { catalog } from '../lib/catalog';
import { groupVersions } from '../lib/dupes';
import { GENRE_LABELS } from '../lib/genreLabels';
import { matches, parsePlain, isPlain, type PlainQuery } from '../lib/plainSearch';
import { settingsStore } from '../lib/store';
import { fmtDuration } from '../lib/format';
import { Row } from './Row';
import { tr } from '../i18n';

/** Ce que l'app a compris de la phrase, à relire d'un coup d'œil */
export function describe(q: PlainQuery): string[] {
  const years = q.from !== undefined && q.to !== undefined ? (q.from === q.to ? String(q.from) : `${q.from} – ${q.to}`) : q.from !== undefined ? tr("depuis {0}", [q.from]) : q.to !== undefined ? tr("jusqu'à {0}", [q.to]) : '';
  return [
    q.type === 'movie' ? tr("Films") : q.type === 'show' ? tr("Séries") : '',
    ...q.genres.map((g) => GENRE_LABELS[g]),
    q.maxMin !== undefined ? tr("moins de {0}", [fmtDuration(q.maxMin * 60)]) : '',
    q.minMin !== undefined ? tr("plus de {0}", [fmtDuration(q.minMin * 60)]) : '',
    years,
    q.watched === undefined ? '' : q.watched ? tr("Déjà vus") : tr("Non vus"),
    q.minRating !== undefined ? tr("les mieux notés") : q.sort === 'dateAdded' ? tr("récents") : '',
  ].filter(Boolean);
}

/** Films et séries qui correspondent à une recherche écrite en langage simple */
export function PlainResults({ text }: { text: string }) {
  const q = useMemo(() => parsePlain(text), [text]);
  const ok = isPlain(q);
  const [all, setAll] = useState<MediaItem[] | null>(null);
  useEffect(() => {
    if (!ok || all) return;
    let off = false;
    void catalog().then((l) => !off && setAll(l)).catch(() => !off && setAll([]));
    return () => {
      off = true;
    };
  }, [ok, all]);
  const items = useMemo(() => {
    if (!ok || !all) return [];
    const l = all.filter((i) => matches(i, q));
    if (q.random) l.sort(() => Math.random() - 0.5);
    else if (q.sort === 'dateAdded') l.sort((a, b) => (b.dateAdded ?? '').localeCompare(a.dateAdded ?? ''));
    else l.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    return (settingsStore.get().groupDuplicates ? groupVersions(l) : l).slice(0, 60);
  }, [ok, all, q]);
  if (!ok) return null;
  const what = describe(q).join(' · ');
  if (!all) return <p className="page-sub" style={{ marginTop: 16 }}><span className="spinner sm" style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 8 }} />{what}</p>;
  if (!items.length) return <p className="page-sub" style={{ marginTop: 16 }}>{tr("Rien dans tes bibliothèques pour : {0}", [what])}</p>;
  return <Row title={what} sub={`${items.length}`} items={items} shape="poster" />;
}
