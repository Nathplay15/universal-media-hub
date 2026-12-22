import { useEffect, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Capacitor } from '@capacitor/core';
import { Pair } from '../plugins';
import { pairDoneHtml, pairPageHtml, sourceFromPair } from '../lib/pairPage';
import { invalidateLibraries, saveSource } from '../direct/engine';
import { useApp } from '../App';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/** Écran TV : QR code à scanner avec le téléphone, sources reçues ajoutées au fur et à mesure */
export default function PairPage() {
  const { refresh } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [got, setGot] = useState<{ name: string; ok: boolean; detail?: string }[]>([]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Pair')) {
      setErr(tr("Disponible dans l'application Android."));
      return;
    }
    let alive = true;
    let sub: { remove: () => Promise<void> } | null = null;
    void Pair.addListener('submit', async ({ id, fields }) => {
      if (id && id !== 'pair') return;
      const src = sourceFromPair(fields);
      if (!src) return;
      toast(tr("Source reçue du téléphone : {0}", [src.name]), 'info');
      try {
        const st = await saveSource(src);
        invalidateLibraries();
        refresh(true);
        if (alive) setGot((g) => [...g, { name: src.name, ok: st.healthy, detail: st.healthy ? st.detail : st.error }]);
        toast(st.healthy ? tr("{0} connectée{1}", [src.name, st.detail ? ` · ${st.detail}` : '']) : tr("Enregistrée, mais la connexion a échoué : {0}", [st.error ?? '']), st.healthy ? 'ok' : 'err');
      } catch (e) {
        if (alive) setGot((g) => [...g, { name: src.name, ok: false, detail: (e as Error).message }]);
      }
    }).then((h) => {
      if (alive) sub = h;
      else void h.remove();
    });
    Pair.start({ id: 'pair', page: pairPageHtml(tr("ta TV")), done: pairDoneHtml() })
      .then((r) => alive && setUrl(r.url))
      .catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
      void sub?.remove();
      void Pair.stop({ id: 'pair' }).catch(() => {});
    };
  }, [refresh]);

  const svg = (() => {
    if (!url) return '';
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  })();

  return (
    <div className="page">
      <TopBar back title={tr("Configurer avec mon téléphone")} />
      <div className="pair">
        <div className="pair-qr">{url ? <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} /> : err ? <Icon name="wifi" size={48} /> : <div className="spinner" />}</div>
        <div className="pair-text">
          <h1 className="page-title">{tr("Scanne ce code avec ton téléphone")}</h1>
          {err ? (
            <p className="form-msg err">{err}</p>
          ) : (
            <>
              <ol className="pair-steps">
                <li>{tr("Connecte ton téléphone au même Wi-Fi que la TV.")}</li>
                <li>{tr("Ouvre l'appareil photo et vise le code (ou tape l'adresse ci-dessous dans le navigateur).")}</li>
                <li>{tr("Choisis le type de source, remplis l'adresse et les identifiants, puis Envoyer.")}</li>
              </ol>
              {url && <div className="pair-url">{url.replace(/\?k=.*/, '')}<span>?k={url.split('?k=')[1]}</span></div>}
            </>
          )}
          {got.length > 0 && (
            <div className="pair-got">
              {got.map((g, i) => (
                <div key={i} className={`pair-row ${g.ok ? 'ok' : 'err'}`}>
                  <Icon name={g.ok ? 'check' : 'alert'} size={18} /> <b>{g.name}</b> {g.detail && <span>· {g.detail}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
