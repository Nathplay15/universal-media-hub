import { useEffect, useState } from 'react';
import type { MediaItem, Person } from '@umh/types';
import { getItem, personWorks } from '../direct/engine';
import { groupVersions } from '../lib/dupes';
import { navigate, routes } from '../lib/router';
import { initials } from '../lib/format';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { tr } from '../i18n';

type Node = { kind: 'title'; it: MediaItem } | { kind: 'person'; p: Person; provider: string };
const id = (n: Node) => (n.kind === 'title' ? n.it.id : `p:${n.p.name}`);
const label = (n: Node) => (n.kind === 'title' ? n.it.title : n.p.name);
const MAX = 10;

/** Ce qui est relié à un nœud : les gens d'un film (réalisation d'abord), ou les titres d'une personne */
async function around(n: Node): Promise<Node[]> {
  if (n.kind === 'title') {
    const it = n.it.people?.length ? n.it : ((await getItem(n.it.id)) ?? n.it);
    const rank = (p: Person) => (p.role === tr("Réalisation") ? 0 : p.role === tr("Scénario") ? 2 : 1);
    const seen = new Set<string>();
    return [...(it.people ?? [])].sort((a, b) => rank(a) - rank(b)).filter((p) => !seen.has(p.name) && !!seen.add(p.name)).map((p) => ({ kind: 'person', p, provider: it.provider }));
  }
  const w = await personWorks(n.p.name, { provider: n.provider, id: n.p.id });
  return groupVersions(w.items).map((it) => ({ kind: 'title', it }));
}

const Bubble = ({ n }: { n: Node }) =>
  n.kind === 'title' ? <span className="art poster"><Img src={n.it.poster} alt="" fallback={<Icon name="film" size={20} />} /></span> : <span className="art"><Img src={n.p.image} alt="" fallback={<span>{initials(n.p.name)}</span>} /></span>;

/** Carte des liens : film → acteurs → films → réalisateur… un appui déplace le centre */
export default function LinksPage({ refId }: { refId: string }) {
  const [path, setPath] = useState<Node[]>([]);
  const [links, setLinks] = useState<Node[] | null>(null);
  const [page, setPage] = useState(0);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    void getItem(refId).then((it) => (it ? setPath([{ kind: 'title', it }]) : setMissing(true)));
  }, [refId]);
  const cur = path[path.length - 1];
  useEffect(() => {
    if (!cur) return;
    let off = false;
    setLinks(null);
    setPage(0);
    void around(cur).then((l) => !off && setLinks(l.filter((x) => id(x) !== id(cur)))).catch(() => !off && setLinks([]));
    return () => {
      off = true;
    };
  }, [cur]);
  if (missing) return <div className="page"><TopBar back title={tr("Carte des liens")} /><Empty icon="link" title={tr("Élément introuvable")} /></div>;
  const shown = links?.slice(page * MAX, page * MAX + MAX) ?? [];
  const pos = shown.map((_, i) => {
    const a = -Math.PI / 2 + (i / shown.length) * 2 * Math.PI;
    return { x: 50 + 39 * Math.cos(a), y: 50 + 41 * Math.sin(a) };
  });
  const open = () => cur && navigate(cur.kind === 'title' ? routes.item(cur.it.id) : routes.person(cur.p.name, { provider: cur.provider, id: cur.p.id, image: cur.p.image }));
  return (
    <div className="page">
      <TopBar back title={tr("Carte des liens")} />
      <h1 className="page-title">{tr("Carte des liens")}</h1>
      <div className="chip-row" style={{ marginTop: 10 }}>
        {path.map((n, i) => <button key={`${i}${id(n)}`} className={`chip ${i === path.length - 1 ? 'active' : ''}`} onClick={() => i < path.length - 1 && setPath(path.slice(0, i + 1))}>{label(n)}</button>)}
      </div>
      <div className="links-map">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{pos.map((p, i) => <line key={i} x1="50" y1="50" x2={p.x} y2={p.y} />)}</svg>
        {shown.map((n, i) => (
          <button key={id(n)} className="link-node" style={{ left: `${pos[i].x}%`, top: `${pos[i].y}%` }} onClick={() => setPath([...path, n])}>
            <Bubble n={n} />
            <span className="n">{label(n)}</span>
            {n.kind === 'person' && n.p.role && <small>{n.p.role}</small>}
          </button>
        ))}
        {cur && (
          <button className="link-node center" onClick={open}>
            <Bubble n={cur} />
            <span className="n">{label(cur)}</span>
          </button>
        )}
      </div>
      <div className="center" style={{ gap: 10, padding: '0 var(--pad)', flexWrap: 'wrap' }}>
        {!links && <div className="spinner sm" />}
        {links?.length === 0 && <p className="page-sub">{tr("Aucun lien connu dans tes sources.")}</p>}
        {links && links.length > MAX && <button className="btn btn-soft btn-sm" onClick={() => setPage((page + 1) * MAX >= links.length ? 0 : page + 1)}>{tr("Autres liens ({0})", [links.length])}</button>}
        {cur && <button className="btn btn-soft btn-sm" onClick={open}><Icon name="info" size={16} /> {tr("Voir la fiche")}</button>}
      </div>
      <div style={{ height: 30 }} />
    </div>
  );
}
