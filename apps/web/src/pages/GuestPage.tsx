import { useState } from 'react';
import qrcode from 'qrcode-generator';
import { useStore } from '../lib/store';
import { guestAvailable, guestStore, startGuest, stopGuest } from '../lib/guest';
import { locale, tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';

/** Mode invité : QR code à scanner, valable jusqu'à l'arrêt ou six heures */
export default function GuestPage() {
  const g = useStore(guestStore);
  const [busy, setBusy] = useState(false);
  const svg = (() => {
    if (!g) return '';
    const qr = qrcode(0, 'M');
    qr.addData(g.url);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  })();
  const start = async () => {
    setBusy(true);
    await startGuest().catch((e: Error) => toast(e.message, 'err'));
    setBusy(false);
  };
  return (
    <div className="page">
      <TopBar back title={tr("Mode invité")} />
      <div className="pair">
        <div className="pair-qr">{g ? <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} /> : busy ? <div className="spinner" /> : <Icon name="users" size={48} />}</div>
        <div className="pair-text">
          <h1 className="page-title">{g ? tr("Fais scanner ce code") : tr("Mode invité")}</h1>
          <p className="page-sub" style={{ padding: 0 }}>{tr("Tes invités cherchent un titre depuis leur téléphone et le proposent ; rien ne se lance sans ton accord. Ils ne voient ni tes réglages, ni tes comptes, et doivent être sur le même Wi-Fi.")}</p>
          {!guestAvailable() ? <p className="form-msg err">{tr("Disponible dans l'application Android.")}</p> : g ? (
            <>
              <div className="pair-url">{g.url.replace(/\?k=.*/, '')}<span>?k={g.url.split('?k=')[1]}</span></div>
              <p className="muted">{tr("Le code marche jusqu'à {0}, tant que l'app est ouverte.", [new Date(g.until).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })])}</p>
              <button className="btn btn-soft" onClick={() => void stopGuest()}><Icon name="x" size={18} /> {tr("Arrêter le mode invité")}</button>
            </>
          ) : (
            <button className="btn btn-accent" disabled={busy} onClick={() => void start()}><Icon name="users" size={18} /> {tr("Démarrer")}</button>
          )}
        </div>
      </div>
    </div>
  );
}
