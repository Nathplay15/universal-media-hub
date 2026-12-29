import { useEffect, useState } from 'react';
import { downloadsStore, myDownloads, fmtBytes } from '../lib/downloads';
import { subLine } from '../lib/format';
import { nearAvailable } from '../lib/near';
import { useStore } from '../lib/store';
import { canSend, inbox, sendingStore, sendTo, stopSending } from '../lib/transfer';
import { tr } from '../i18n';
import { Icon } from './icons';
import { NearDoor, NearList } from './Near';
import { Sheet } from './Sheet';
import { toast } from './toast';

/** Hors de cette page, l'app ne se laisse plus trouver ; un envoi en cours va quand même jusqu'au bout */
let viewing = false;
const settle = () => {
  const d = inbox.store.get();
  if (d && !viewing && !d.inside.length) void inbox.close();
};
inbox.store.subscribe(settle);

/** Téléchargements envoyés à un autre appareil, ou reçus de lui, par le Wi-Fi */
export function Transfer() {
  const [panel, setPanel] = useState<'send' | 'receive' | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [where, setWhere] = useState(false);
  const all = useStore(downloadsStore);
  const open = useStore(inbox.store, (d) => !!d);
  const sending = useStore(sendingStore);
  const list = myDownloads(all).filter(canSend).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  useEffect(() => {
    viewing = true;
    return () => {
      viewing = false;
      settle();
    };
  }, []);
  if (!nearAvailable()) return null;
  const close = () => {
    setPanel(null);
    setWhere(false);
  };
  const chosen = list.filter((d) => picked.has(d.ref));
  const toggle = (ref: string) => setPicked((p) => {
    const n = new Set(p);
    if (!n.delete(ref)) n.add(ref);
    return n;
  });
  return (
    <>
      <div className="xfer">
        {list.length > 0 && <button className="btn btn-sm btn-soft" onClick={() => setPanel('send')}><Icon name="upload" size={16} /> {tr("Envoyer à un appareil")}</button>}
        <button className="btn btn-sm btn-soft" onClick={() => { setPanel('receive'); void inbox.open().catch((e: Error) => { toast(e.message, 'err'); setPanel(null); }); }}><Icon name="download" size={16} /> {tr("Recevoir")}</button>
      </div>
      {sending && !panel && (
        <button className="found-row" style={{ margin: '0 var(--pad) 10px', width: 'auto' }} onClick={() => setPanel('send')}>
          <Icon name="upload" size={20} /><span className="b"><b>{tr("Envoi vers {0}", [sending.to])}</b><span>{fmtBytes(sending.bytes)} / {fmtBytes(sending.total)}</span></span>
        </button>
      )}
      {panel === 'receive' && (
        <Sheet onClose={close} label={tr("Recevoir")}>
          <div className="sheet-title">{tr("Recevoir")}</div>
          <div className="party sheet-in">
            {open && <NearDoor door={inbox} wait={tr("Sur l'autre appareil : Téléchargements, Envoyer à un appareil.")} />}
            <p className="muted">{tr("Garde l'app ouverte le temps de l'envoi. Les titres reçus apparaissent dans la liste.")}</p>
            {open && <button className="btn btn-soft" onClick={() => { void inbox.close(); close(); }}>{tr("Ne plus recevoir")}</button>}
          </div>
        </Sheet>
      )}
      {panel === 'send' && (
        <Sheet onClose={close} label={tr("Envoyer à un appareil")} wide>
          <div className="sheet-title">{sending ? tr("Envoi vers {0}", [sending.to]) : where ? tr("Vers quel appareil ?") : tr("Que veux-tu envoyer ?")}</div>
          <div className="party sheet-in">
            {sending ? (
              <>
                {sending.step === 'ask' ? <div className="found-row muted"><div className="spinner sm" /><span style={{ flex: 1 }}>{tr("Accepte la demande sur {0}…", [sending.to])}</span></div> : (
                  <>
                    <div className="card-progress" style={{ position: 'static' }}><div style={{ width: `${sending.total ? Math.min(100, (sending.bytes / sending.total) * 100) : 0}%` }} /></div>
                    <p className="muted">{tr("{0} sur {1} titre(s)", [sending.done, sending.count])} · {fmtBytes(sending.bytes)} / {fmtBytes(sending.total)}</p>
                    {sending.step === 'on' && <p className="muted">{tr("Garde l'app ouverte jusqu'à la fin.")}</p>}
                  </>
                )}
                <button className="btn btn-soft" onClick={stopSending}>{sending.step === 'done' ? tr("Fermer") : tr("Annuler")}</button>
              </>
            ) : where ? (
              <NearList kind="files" empty={tr("Recherche sur le Wi-Fi… Sur l'autre appareil : Téléchargements, Recevoir.")} onPick={(n) => { setWhere(false); void sendTo(n, chosen).then(() => setPicked(new Set())).catch((e: Error) => toast(e.message, 'err')); }} />
            ) : (
              <>
                <div className="xfer-list">
                  {list.map((d) => (
                    <button key={d.ref} className="found-row" role="checkbox" aria-checked={picked.has(d.ref)} onClick={() => toggle(d.ref)}>
                      <Icon name={picked.has(d.ref) ? 'check-circle-fill' : 'plus'} size={22} color={picked.has(d.ref) ? 'var(--accent)' : undefined} />
                      <span className="b"><b>{d.item.title}</b><span>{[subLine(d.item), fmtBytes(d.bytes || d.total)].filter(Boolean).join(' · ')}</span></span>
                    </button>
                  ))}
                </div>
                <button className="btn btn-accent" disabled={!chosen.length} onClick={() => setWhere(true)}>{tr("Continuer")}{chosen.length ? ` · ${fmtBytes(chosen.reduce((a, d) => a + (d.bytes || d.total), 0))}` : ''}</button>
              </>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
