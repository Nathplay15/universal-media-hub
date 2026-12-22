import { useState } from 'react';
import type { Library, MediaItem } from '@umh/types';
import { listItems } from '../direct/engine';
import { fmtDuration } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { Section } from './Row';
import { Sheet } from './Sheet';
import { Card } from './Card';
import { Icon } from './icons';
import { tr } from '../i18n';
import { pickForTime } from '../lib/discover';

const CHOICES = [30, 60, 90, 120, 150, 180];

export function TimeBox({ libraries, nextUp }: { libraries: Library[]; nextUp: MediaItem[] }) {
  const [sel, setSel] = useState<number | null>(null);
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const movieLibs = libraries.filter((l) => l.type === 'movie').slice(0, 4);
  if (!movieLibs.length && !nextUp.length) return null;
  const choose = async (m: number) => {
    setSel(m);
    setItems(null);
    const pools = await Promise.all(
      movieLibs.map((l) => listItems(l.provider, l.id, { limit: 120, sort: 'random', filter: 'unwatched' }).then((r) => r.items).catch(() => [] as MediaItem[])),
    );
    setItems(pickForTime(m, pools.flat(), nextUp));
  };
  const label = (m: number) => (m < 60 ? `${m} min` : fmtDuration(m * 60));
  return (
    <>
      <Section title={tr("Tu as combien de temps ?")}>
        <div className="chip-row time-chips">
          {CHOICES.map((m) => (
            <button key={m} className="chip" onClick={() => void choose(m)}>
              <Icon name="clock" size={15} /> {label(m)}
            </button>
          ))}
        </div>
      </Section>
      {sel !== null && (
        <Sheet onClose={() => setSel(null)} label={tr("Pour {0}", [label(sel)])}>
          <div className="sheet-title">{tr("Pour {0}", [label(sel)])}</div>
          {items === null ? (
            <div className="center" style={{ padding: 40 }}><div className="spinner" /></div>
          ) : items.length === 0 ? (
            <p className="muted" style={{ padding: '10px 20px 24px' }}>{tr("Rien de non vu qui tienne dans ce temps-là.")}</p>
          ) : (
            <div className="grid time-grid">
              {items.map((it) => (
                <Card key={it.id} it={it} shape="poster" subtitle={it.duration ? fmtDuration(it.duration) : undefined} onPress={() => { setSel(null); navigate(routes.item(it.id)); }} />
              ))}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
