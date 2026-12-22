import { useEffect, useMemo, useState } from 'react';
import type { MediaItem, Person } from '@umh/types';
import { getItem, personWorks } from '../direct/engine';
import { readableError } from '../direct/http';
import { groupVersions } from '../lib/dupes';
import { fmtClock } from '../lib/format';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Sheet, SheetItem } from '../ui/Sheet';
import { tr } from '../i18n';
import { findLines } from './dialogue';
import type { Cue } from './subs';

/** Retrouver un passage par ce qui y est dit */
export function DialogueSheet({ container, load, onPick, onClose }: { container: HTMLElement | null; load: () => Promise<Cue[]>; onPick: (t: number) => void; onClose: () => void }) {
  const [cues, setCues] = useState<Cue[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    let off = false;
    load().then((c) => !off && setCues(c)).catch((e: Error) => !off && setErr(readableError(e.message)));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const found = useMemo(() => (cues ? findLines(cues, q) : []), [cues, q]);
  return (
    <Sheet container={container} onClose={onClose} label={tr("Chercher une réplique")}>
      <div className="sheet-title">{tr("Chercher une réplique")}</div>
      <div className="form" style={{ paddingTop: 0 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Quelques mots entendus dans le film…")} aria-label={tr("Chercher une réplique")} />
      </div>
      {err ? <p className="page-sub">{tr("Sous-titres indisponibles : {0}", [err])}</p>
        : !cues ? <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><div className="spinner" /></div>
        : q.trim().length < 2 ? <p className="page-sub">{tr("La recherche se fait dans les sous-titres.")}</p>
        : !found.length ? <p className="page-sub">{tr("Personne ne dit ça dans ces sous-titres.")}</p>
        : found.map((l) => <SheetItem key={l.start} icon={<Icon name="cc" size={18} />} label={l.text} right={fmtClock(l.start)} onClick={() => onPick(l.start)} />)}
    </Sheet>
  );
}

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

/** « C'est qui ? » : la distribution, et les autres titres de chacun dans les bibliothèques */
export function CastSheet({ item, container, onOpen, onClose }: { item: MediaItem; container: HTMLElement | null; onOpen: (it: MediaItem) => void; onClose: () => void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [works, setWorks] = useState<Record<string, MediaItem[]>>({});
  useEffect(() => {
    let off = false;
    (async () => {
      const own = item.people ?? (await getItem(item.id).catch(() => null))?.people ?? [];
      // Épisode : ses invités d'abord, puis les acteurs de la série
      const show = item.seriesId ? ((await getItem(item.seriesId).catch(() => null))?.people ?? []) : [];
      const all = [...own, ...show].filter((p, i, l) => l.findIndex((x) => x.name === p.name) === i);
      if (!off) setPeople(all);
    })();
    return () => {
      off = true;
    };
  }, [item]);
  const pick = (p: Person) => {
    setWho(who === p.name ? null : p.name);
    if (works[p.name]) return;
    personWorks(p.name, { provider: item.provider, id: p.id })
      .then((r) => groupVersions(r.items).filter((x) => x.id !== item.id && x.id !== item.seriesId))
      .catch(() => [] as MediaItem[])
      .then((l) => setWorks((w) => ({ ...w, [p.name]: l })));
  };
  return (
    <Sheet container={container} onClose={onClose} label={tr("C'est qui ?")}>
      <div className="sheet-title">{tr("C'est qui ?")}</div>
      {!people ? <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><div className="spinner" /></div> : !people.length && <p className="page-sub">{tr("La distribution n'est pas connue pour ce titre.")}</p>}
      {people?.slice(0, 40).map((p) => (
        <div key={p.name}>
          <button className={`sheet-item who ${who === p.name ? 'active' : ''}`} onClick={() => pick(p)} aria-expanded={who === p.name}>
            <span className="who-face"><Img src={p.image} fallback={<b>{initials(p.name)}</b>} /></span>
            <span><span className="who-name">{p.name}</span>{p.role && <span className="who-role">{p.role}</span>}</span>
            <Icon name={who === p.name ? 'chevron-up' : 'chevron-down'} size={18} />
          </button>
          {who === p.name && (
            <div className="who-works">
              {!works[p.name] ? <div className="spinner sm" />
                : !works[p.name].length ? <span className="muted">{tr("Aucun autre titre dans tes bibliothèques.")}</span>
                : works[p.name].slice(0, 20).map((w) => (
                  <button key={w.id} onClick={() => onOpen(w)}><Img src={w.poster ?? w.thumb} fallback={<Icon name="film" size={20} />} /><span>{w.title}</span></button>
                ))}
            </div>
          )}
        </div>
      ))}
    </Sheet>
  );
}
