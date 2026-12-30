import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { dailyStore, historyStore } from '../lib/store';
import { drawMonth, monthName, monthOf } from '../lib/monthCard';
import { Downloads } from '../plugins';
import { locale, tr } from '../i18n';
import { Icon } from './icons';
import { Sheet } from './Sheet';
import { toast } from './toast';

/** Bilan d'un mois, en image */
export function MonthRecap({ hours, onClose }: { hours: (s: number) => string; onClose: () => void }) {
  const [back, setBack] = useState(() => (new Date().getDate() < 8 ? 1 : 0));
  const [pic, setPic] = useState<string | null>(null);
  const now = new Date();
  const month = monthOf(dailyStore.get(), historyStore.get(), now.getFullYear(), now.getMonth() - back);
  useEffect(() => {
    let off = false;
    setPic(null);
    void drawMonth(month, hours).then((c) => !off && setPic(c.toDataURL('image/png')));
    return () => {
      off = true;
    };
  }, [back]); // eslint-disable-line react-hooks/exhaustive-deps
  const share = async () => {
    if (!pic) return;
    const name = `mediahub-${month.from.getFullYear()}-${month.from.getMonth() + 1}.png`;
    if (!Capacitor.isNativePlatform()) {
      const a = document.createElement('a');
      a.href = pic;
      a.download = name;
      return a.click();
    }
    try {
      const r = await Downloads.savePicture({ name, data: pic.slice(pic.indexOf(',') + 1), mime: 'image/png' });
      await Downloads.shareFile({ uri: r.uri, mime: 'image/png', title: monthName(month.from) });
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  return (
    <Sheet onClose={onClose} label={tr("Bilan du mois")}>
      <div className="sheet-title">{tr("Bilan du mois")}</div>
      <div className="chip-row">
        {[0, 1, 2, 3, 4, 5].map((n) => <button key={n} className={`chip ${back === n ? 'active' : ''}`} aria-pressed={back === n} onClick={() => setBack(n)}>{new Date(now.getFullYear(), now.getMonth() - n, 1).toLocaleDateString(locale, { month: 'long' })}</button>)}
      </div>
      <div className="month-card">{pic ? <img src={pic} alt={`${monthName(month.from)} : ${hours(month.secs)}`} /> : <div className="spinner" />}</div>
      <div style={{ padding: '0 20px 20px' }}><button className="btn btn-accent" disabled={!pic} onClick={() => void share()}><Icon name="share" size={18} /> {tr("Partager l'image")}</button></div>
    </Sheet>
  );
}
