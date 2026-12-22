import { useEffect, useState } from 'react';
import { browseNear, nearStore, type Near, type NearKind, type Reception, type Visitor } from '../lib/near';
import { useStore } from '../lib/store';
import { tvUrl } from '../lib/tvRemote';
import { tr } from '../i18n';
import { Icon } from './icons';

/** Appareils trouvés sur le Wi-Fi, ou adresse et code recopiés à la main */
export function NearList({ kind, empty, onPick }: { kind: NearKind; empty: string; onPick: (n: Pick<Near, 'name' | 'url'>) => void }) {
  const list = useStore(nearStore).filter((n) => n.kind === kind);
  const [manual, setManual] = useState(false);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  useEffect(browseNear, []);
  const url = /:\d+$/.test(address.trim()) ? tvUrl(address, code) : null;
  return (
    <>
      {list.map((n) => (
        <button key={n.id} className="found-row" onClick={() => onPick(n)}>
          <Icon name={/tv/i.test(n.name) ? 'tv' : 'phone'} size={22} />
          <span className="b"><b>{n.name}</b></span>
          <Icon name="chevron-right" size={18} />
        </button>
      ))}
      <div className="found-row muted"><div className="spinner sm" /><span style={{ flex: 1 }}>{empty}</span></div>
      {!manual ? (
        <button className="btn btn-soft btn-sm" onClick={() => setManual(true)}>{tr("Taper l'adresse")}</button>
      ) : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); if (url) onPick({ name: address.trim(), url }); }}>
          <div className="field"><label htmlFor="near-a">{tr("Adresse affichée sur l'autre appareil")}</label><input id="near-a" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.20:8746" inputMode="url" autoCapitalize="off" autoComplete="off" /></div>
          <div className="field"><label htmlFor="near-c">{tr("Code")}</label><input id="near-c" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="off" autoComplete="off" /></div>
          <button className="btn btn-accent" disabled={!url}>{tr("Se connecter")}</button>
        </form>
      )}
    </>
  );
}

/** Cet appareil attend les autres : adresse, demandes à accepter, appareils reliés */
export function NearDoor({ door, wait }: { door: Reception; wait: string }) {
  const d = useStore(door.store);
  useEffect(() => {
    door.watched = true;
    return () => void (door.watched = false);
  }, [door]);
  if (!d) return null;
  const row = (v: Visitor, inside: boolean) => (
    <div key={v.me} className="found-row">
      <Icon name={inside ? 'check-circle-fill' : 'phone'} size={22} color={inside ? 'var(--accent)' : undefined} />
      <span className="b"><b>{v.name}</b>{!inside && v.what && <span style={{ whiteSpace: 'normal' }}>{v.what}</span>}</span>
      {!inside && <button className="btn btn-accent btn-sm" onClick={() => door.accept(v)}>{tr("Accepter")}</button>}
      <button className="icon-btn" onClick={() => door.refuse(v)} aria-label={inside ? tr("Retirer") : tr("Refuser")}><Icon name="x" size={18} /></button>
    </div>
  );
  return (
    <>
      {d.waiting.map((v) => row(v, false))}
      {d.inside.map((v) => row(v, true))}
      {!d.waiting.length && !d.inside.length && <div className="found-row muted"><div className="spinner sm" /><span style={{ flex: 1 }}>{wait}</span></div>}
      <p className="near-addr">{tr("Si l'autre appareil ne te trouve pas :")} <b>{d.address}</b> · {tr("code")} <b>{d.code}</b></p>
    </>
  );
}
