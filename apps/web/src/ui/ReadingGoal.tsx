import { useState } from 'react';
import { GOALS, minutesOn, readingStore, streak } from '../lib/reading';
import { useStore } from '../lib/store';
import { Icon } from './icons';
import { Sheet, SheetItem } from './Sheet';
import { tr } from '../i18n';

/** Objectif de lecture du jour, avec les jours de suite */
export function ReadingGoal() {
  const r = useStore(readingStore);
  const [open, setOpen] = useState(false);
  const min = minutesOn(r);
  const days = streak(r);
  const label = (g: number) => (g ? tr("{0} min par jour", [g]) : tr("Pas d'objectif"));
  return (
    <>
      <button className="read-goal" onClick={() => setOpen(true)}>
        <span className="ring" style={{ '--p': `${r.goal ? Math.min(100, (min / r.goal) * 100) : 0}%` } as React.CSSProperties}><Icon name={r.goal && min >= r.goal ? 'check' : 'book-open'} size={20} /></span>
        <span className="b">
          <b>{r.goal ? tr("{0} min sur {1} aujourd'hui", [min, r.goal]) : min ? tr("{0} min de lecture aujourd'hui", [min]) : tr("Objectif de lecture")}</b>
          <small>{r.goal ? (days > 1 ? tr("{0} jours de suite", [days]) : tr("Livres, BD et mangas comptent tous")) : tr("Choisis un temps de lecture par jour")}</small>
        </span>
        <Icon name="chevron-right" size={18} />
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)} label={tr("Objectif de lecture")}>
          <div className="sheet-title">{tr("Objectif de lecture")}</div>
          {GOALS.map((g) => <SheetItem key={g} icon={<Icon name={g ? 'clock' : 'x'} />} active={r.goal === g} label={label(g)} onClick={() => { readingStore.set((s) => ({ ...s, goal: g })); setOpen(false); }} />)}
        </Sheet>
      )}
    </>
  );
}
