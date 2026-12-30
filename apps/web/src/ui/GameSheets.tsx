import { useEffect, useState } from 'react';
import { cheatCode, dropSlot, gamesStore, noteGame, slotShot, slotsStore, type Cheat } from '../lib/emulator';
import { openPads } from '../lib/padServer';
import { relDate } from '../lib/format';
import { useStore } from '../lib/store';
import { Icon } from './icons';
import { Qr } from './Qr';
import { Sheet, SheetItem } from './Sheet';
import { tr } from '../i18n';

function Shot({ refId, at }: { refId: string; at: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let off = false;
    void slotShot(refId, at).then((b) => {
      if (b && !off) setSrc((url = URL.createObjectURL(b)));
    });
    return () => {
      off = true;
      URL.revokeObjectURL(url);
    };
  }, [refId, at]);
  return src ? <img src={src} alt="" /> : <Icon name="gamepad" size={26} />;
}

/** Moments gardés, avec leur image. `last` : partie figée en quittant */
export function SlotsSheet({ refId, last, onPick, onClose }: { refId: string; last?: number; onPick: (at: number | 'last') => void; onClose: () => void }) {
  const slots = useStore(slotsStore, (s) => s[refId]) ?? [];
  const [edit, setEdit] = useState(false);
  const when = (t: number) => relDate(new Date(t).toISOString());
  return (
    <Sheet over onClose={onClose} label={tr("Moments gardés")}>
      <div className="sheet-title">{tr("Moments gardés")}</div>
      {!slots.length && !last && <p className="muted" style={{ margin: '0 20px 12px' }}>{tr("Aucun moment gardé pour ce jeu")}</p>}
      <div className="slot-grid">
        {slots.map((at) => (
          <button key={at} className="slot" onClick={() => (edit ? void dropSlot(refId, at) : onPick(at))}>
            <span className="shot"><Shot refId={refId} at={at} />{edit && <span className="del"><Icon name="trash" size={18} /></span>}</span>
            <span className="d">{when(at)}</span>
          </button>
        ))}
      </div>
      {last && !edit && Math.abs(last - (slots[0] ?? 0)) > 15_000 ? <SheetItem icon={<Icon name="history" />} label={tr("Dernière partie quittée")} right={when(last)} onClick={() => onPick('last')} /> : null}
      {slots.length > 0 && <SheetItem icon={<Icon name={edit ? 'check' : 'trash'} />} label={edit ? tr("Terminé") : tr("Effacer des moments")} onClick={() => setEdit(!edit)} />}
      <SheetItem icon={<Icon name="x" />} label={tr("Fermer")} onClick={onClose} />
    </Sheet>
  );
}

/** Codes de triche du jeu ; `apply` : ceux à activer */
export function CheatsSheet({ refId, apply, onClose }: { refId: string; apply: (codes: string[]) => void; onClose: () => void }) {
  const list = useStore(gamesStore, (s) => s[refId]?.cheats) ?? [];
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const put = (l: Cheat[]) => {
    noteGame(refId, { cheats: l });
    apply(l.filter((c) => c.on).map((c) => c.code));
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const c = cheatCode(code);
    if (!c) return;
    put([...list.filter((x) => x.code !== c), { name: name.trim() || c, code: c, on: true }]);
    setName('');
    setCode('');
  };
  return (
    <Sheet over onClose={onClose} label={tr("Codes de triche")}>
      <div className="sheet-title">{tr("Codes de triche")}</div>
      {list.map((c, i) => (
        <div key={c.code} className="cheat">
          <button className="setting" role="switch" aria-checked={c.on} onClick={() => put(list.map((x, k) => (k === i ? { ...x, on: !x.on } : x)))}>
            <div className="b"><div className="t">{c.name}</div>{c.name !== c.code && <div className="s">{c.code}</div>}</div>
            <span className={`switch ${c.on ? 'on' : ''}`} />
          </button>
          <button className="icon-btn" aria-label={tr("Supprimer")} onClick={() => put(list.filter((_, k) => k !== i))}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      <form className="cheat-form" onSubmit={add}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Nom (vies infinies…)")} aria-label={tr("Nom")} maxLength={60} />
        <textarea value={code} onChange={(e) => setCode(e.target.value)} placeholder={tr("Code Game Genie ou Action Replay")} aria-label={tr("Code")} rows={2} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        <button className="btn btn-accent" type="submit" disabled={!code.trim()}><Icon name="plus" size={18} /> {tr("Ajouter")}</button>
      </form>
      <p className="muted" style={{ margin: '4px 20px 0', fontSize: '.85rem' }}>{tr("Un code doit correspondre à la version exacte du jeu. S'il bloque la partie, désactive-le puis redémarre la console.")}</p>
    </Sheet>
  );
}

export type OpenPads = Awaited<ReturnType<typeof openPads>>;

/** QR code de la manette, à scanner avec le téléphone de l'autre joueur */
export function PadSheet({ pads, onClose }: { pads: OpenPads; onClose: () => void }) {
  const [n, setN] = useState(pads.count());
  useEffect(() => {
    const t = window.setInterval(() => setN(pads.count()), 700);
    return () => window.clearInterval(t);
  }, [pads]);
  return (
    <Sheet over onClose={onClose} label={tr("Un téléphone comme manette")}>
      <div className="sheet-title">{tr("Un téléphone comme manette")}</div>
      <div className="share-qr"><Qr text={pads.url} /></div>
      <p className="muted" style={{ textAlign: 'center', margin: '8px 20px' }}>{n ? tr("{0} téléphone(s) branché(s)", [n]) : tr("Scanne ce code avec le téléphone, sur le même Wi-Fi. Rien à installer.")}</p>
      <SheetItem icon={<Icon name="play" />} label={tr("Jouer")} onClick={onClose} />
    </Sheet>
  );
}
