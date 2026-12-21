import { useEffect, useState } from 'react';
import { getSources } from '../direct/engine';
import { MEDIA_STATUS, SeerrClient, statusLabel, type SeerrResult } from '../direct/providers/seerr';
import { navigate } from '../lib/router';
import { Section } from './Row';
import { Icon } from './icons';
import { Img } from './Img';
import { tr } from '../i18n';

export function SeerrCard({ r, onOpen, grid }: { r: SeerrResult; onOpen: (r: SeerrResult) => void; grid?: boolean }) {
  const st = statusLabel(r.status);
  return (
    <button className="card" style={grid ? { width: 'auto' } : undefined} onClick={() => onOpen(r)} aria-label={r.title}>
      <div className="card-media">
        <Img src={r.poster} alt="" fallback={<div className="card-fallback"><Icon name={r.mediaType === 'tv' ? 'tv' : 'film'} size={30} /><span>{r.title}</span></div>} />
        <div className="card-badge-tl"><span className="badge">{r.mediaType === 'tv' ? tr("SÉRIE") : 'FILM'}</span></div>
        {st.tone !== 'none' && (
          <div className="card-badge-tr">
            <span className={`badge ${st.tone === 'ok' ? 'ok' : st.tone === 'accent' ? 'accent' : 'warn'}`} title={st.text}>
              <Icon name={st.tone === 'ok' ? 'check' : 'clock'} size={12} strokeWidth={3} />
            </span>
          </div>
        )}
      </div>
      <div className="card-title">{r.title}</div>
      <div className="card-sub">{[r.year, r.rating ? `★ ${r.rating.toFixed(1)}` : null].filter(Boolean).join(' · ')}</div>
    </button>
  );
}


let clientP: Promise<SeerrClient | null> | null = null;
let clientVer = '';
/** Client Seerr de la première source active (null sans Seerr) */
export async function seerrClient(): Promise<SeerrClient | null> {
  const src = (await getSources()).find((s) => s.type === 'jellyseerr' && s.enabled);
  const ver = src ? `${src.id}|${src.baseUrl}|${src.token}|${src.username}` : '';
  if (!clientP || ver !== clientVer) {
    clientVer = ver;
    clientP = Promise.resolve(src ? new SeerrClient(src) : null);
  }
  return clientP;
}

export const openSeerr = (r: { mediaType: string; id: number }) => navigate(`/requests?open=${r.mediaType}:${r.id}`);

/** Rangée de titres Seerr (à demander), masquée sans Seerr ou sans résultat */
export function SeerrRow({ title, sub, load, hideAvailable = true, deps = [] }: { title: string; sub?: string; load: (c: SeerrClient) => Promise<SeerrResult[]>; hideAvailable?: boolean; deps?: unknown[] }) {
  const [items, setItems] = useState<SeerrResult[] | null>(null);
  useEffect(() => {
    let off = false;
    setItems(null);
    seerrClient()
      .then((c) => (c ? load(c) : []))
      .then((r) => !off && setItems(r.filter((x) => x.mediaType !== 'person' && (!hideAvailable || x.status !== MEDIA_STATUS.AVAILABLE))))
      .catch(() => !off && setItems([]));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  if (!items?.length) return null;
  return (
    <Section title={title} sub={sub}>
      <div className="row-scroll">{items.map((r) => <SeerrCard key={`${r.mediaType}${r.id}`} r={r} onOpen={openSeerr} />)}</div>
    </Section>
  );
}
