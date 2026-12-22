import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getChildren, getItem } from '../direct/engine';
import { lastEpisode } from '../lib/recap';
import { seasonOverviews } from '../lib/tmdb';
import { epCode } from '../lib/format';
import { Sheet } from './Sheet';
import { Icon } from './icons';
import { tr } from '../i18n';

interface Part {
  season: MediaItem;
  overview?: string;
  first?: MediaItem;
  last?: MediaItem | null;
}

/** « Avant de commencer la saison N » : le résumé des saisons précédentes, une par une */
export function SeasonRecapButton({ show, seasons, current }: { show: MediaItem; seasons: MediaItem[]; current: string | null }) {
  const [open, setOpen] = useState(false);
  const cur = seasons.find((s) => s.id === current);
  const before = seasons.filter((s) => (s.seasonNumber ?? 0) > 0 && (s.seasonNumber ?? 0) < (cur?.seasonNumber ?? 0));
  if (!cur || !before.length) return null;
  return (
    <div style={{ padding: '2px var(--pad) 12px' }}>
      <button className="btn btn-soft btn-sm" onClick={() => setOpen(true)}><Icon name="history" size={16} /> {before.length === 1 ? tr("Résumé de la saison précédente") : tr("Résumé des saisons précédentes")}</button>
      {open && <RecapSheet show={show} seasons={before} onClose={() => setOpen(false)} />}
    </div>
  );
}

function RecapSheet({ show, seasons, onClose }: { show: MediaItem; seasons: MediaItem[]; onClose: () => void }) {
  const [parts, setParts] = useState<Part[] | null>(null);
  useEffect(() => {
    let off = false;
    void (async () => {
      const tmdb: Record<number, string> = await seasonOverviews(show, seasons.map((s) => s.seasonNumber!)).catch(() => ({}));
      const l = await Promise.all(
        seasons.map(async (season): Promise<Part> => {
          const eps = (await getChildren(season.id).catch(() => [] as MediaItem[])).filter((e) => e.overview);
          const last = lastEpisode(eps);
          const first = eps.find((e) => e.id !== last?.id);
          const own = season.overview ?? (await getItem(season.id).catch(() => null))?.overview;
          // Certains serveurs recopient le résumé de la série sur chaque saison
          return { season, overview: own && own !== show.overview ? own : tmdb[season.seasonNumber!], first, last };
        }),
      );
      if (!off) setParts(l);
    })();
    return () => {
      off = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet onClose={onClose} label={tr("Précédemment")}>
      <div className="sheet-title">{tr("Précédemment")} · {show.title}</div>
      {!parts && <div className="center" style={{ padding: 30 }}><div className="spinner" /></div>}
      <div className="recap-list">
        {parts?.map((p) => (
          <section key={p.season.id}>
            <h4>{p.season.title}</h4>
            {p.overview && <p>{p.overview}</p>}
            {/* Sans résumé de saison : comment elle commence, et comment elle finit */}
            {!p.overview && p.first && <p><b>{epCode(p.first)}</b> {p.first.overview}</p>}
            {p.last && <p><b>{tr("Comment ça finit")} · {epCode(p.last)}</b> {p.last.overview}</p>}
            {!p.overview && !p.last && <p className="muted">{tr("Pas de résumé pour cette saison.")}</p>}
          </section>
        ))}
      </div>
    </Sheet>
  );
}
