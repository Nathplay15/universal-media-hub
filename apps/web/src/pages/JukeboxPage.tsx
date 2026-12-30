import { useState } from 'react';
import { dropWish, jukeAvailable, jukeStore, startJuke, stopJuke } from '../lib/jukebox';
import { useStore } from '../lib/store';
import { audioStore } from '../player/audioStore';
import { tr } from '../i18n';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { TopBar } from '../ui/Layout';
import { Qr } from '../ui/Qr';
import { toast } from '../ui/toast';

/** File de soirée : le code à scanner, et les demandes dans l'ordre des votes */
export default function JukeboxPage() {
  const j = useStore(jukeStore);
  const cur = useStore(audioStore, (a) => a.queue[a.index]);
  const [busy, setBusy] = useState(false);
  return (
    <div className="page">
      <TopBar back title={tr("File de soirée")} />
      <div className="pair">
        <div className="pair-qr">{j ? <Qr text={j.url} /> : busy ? <div className="spinner" /> : <Icon name="music" size={48} />}</div>
        <div className="pair-text">
          <h1 className="page-title">{j ? tr("Fais scanner ce code") : tr("File de soirée")}</h1>
          <p className="page-sub" style={{ padding: 0 }}>{tr("Tes invités ajoutent leurs titres depuis leur téléphone, sans rien installer, et votent pour le prochain. Ils ne voient que ta musique, et doivent être sur le même Wi-Fi.")}</p>
          {!jukeAvailable() ? <p className="form-msg err">{tr("Disponible dans l'application Android.")}</p> : j ? (
            <>
              <div className="pair-url">{j.url.replace(/\?k=.*/, '')}<span>?k={j.url.split('?k=')[1]}</span></div>
              {!cur && <p className="muted">{tr("Lance une musique, ou attends la première demande.")}</p>}
              <button className="btn btn-soft" onClick={() => void stopJuke()}><Icon name="x" size={18} /> {tr("Terminer la soirée")}</button>
            </>
          ) : <button className="btn btn-accent" disabled={busy} onClick={() => { setBusy(true); void startJuke().catch((e: Error) => toast(e.message, 'err')).finally(() => setBusy(false)); }}><Icon name="users" size={18} /> {tr("Démarrer")}</button>}
        </div>
      </div>
      {j && j.list.length > 0 && (
        <div className="list" style={{ marginTop: 18 }}>
          {j.list.map((w) => (
            <div key={w.item.id} className="list-item">
              <div className="list-thumb sq"><Img src={w.item.poster} fallback={<Icon name="music" size={18} />} /></div>
              <div className="list-body"><div className="list-title">{w.item.title}</div><div className="list-sub">{w.item.artist} · {w.name}</div></div>
              <span className="badge">▲ {w.votes.length}</span>
              <button className="icon-btn" onClick={() => dropWish(w)} aria-label={tr("Retirer {0}", [w.item.title])}><Icon name="x" size={18} /></button>
            </div>
          ))}
        </div>
      )}
      <div style={{ height: 30 }} />
    </div>
  );
}
