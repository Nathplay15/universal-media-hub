import { useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { onRemoteState, pingTv, remoteAvailable, remoteState, syncRemoteServer, tvUrl, type RemoteState } from '../lib/tvRemote';
import { setSetting, useSettings, useStore } from '../lib/store';
import { linkStore, sendEverything, syncWithTv } from '../lib/deviceLink';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const isTv = () => document.documentElement.classList.contains('tv');

/** Réglages → Télécommande (sur la TV) ou Ma TV (sur le téléphone) */
export default function TvLinkPage() {
  return isTv() ? <TvSide /> : <PhoneSide />;
}

/** TV : QR code de la télécommande, adresse et code à taper dans l'app du téléphone */
function TvSide() {
  const s = useSettings();
  const [st, setSt] = useState<RemoteState | null>(remoteState());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const off = onRemoteState(setSt);
    setBusy(true);
    void syncRemoteServer().then((r) => setSt(r)).finally(() => setBusy(false));
    return off;
  }, [s.phoneRemote]);
  const svg = (() => {
    if (!st) return '';
    const qr = qrcode(0, 'M');
    qr.addData(st.url);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  })();
  return (
    <div className="page">
      <TopBar back title={tr("Télécommande sur le téléphone")} />
      <div style={{ padding: '8px var(--pad) 0' }}>
        <div className="settings-card">
          <button className="setting" role="switch" aria-checked={s.phoneRemote} onClick={() => setSetting('phoneRemote', !s.phoneRemote)}>
            <div className="ico" style={{ background: 'linear-gradient(135deg,#7c5cff,#2fb5ff)' }}><Icon name="remote" size={19} /></div>
            <div className="b"><div className="t">{tr("Piloter la TV depuis un téléphone")}</div><div className="s">{tr("Le téléphone se connecte à la TV par ton Wi-Fi, sans passer par Internet")}</div></div>
            <span className={`switch ${s.phoneRemote ? 'on' : ''}`} />
          </button>
        </div>
      </div>
      {!remoteAvailable() ? (
        <p className="form-msg err" style={{ margin: '18px var(--pad)' }}>{tr("Disponible dans l'application Android.")}</p>
      ) : s.phoneRemote ? (
        <div className="pair">
          <div className="pair-qr">{st ? <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} /> : busy ? <div className="spinner" /> : <Icon name="wifi" size={48} />}</div>
          <div className="pair-text">
            {st ? (
              <>
                <h1 className="page-title">{tr("Scanne ce code avec ton téléphone")}</h1>
                <ol className="pair-steps">
                  <li>{tr("Connecte ton téléphone au même Wi-Fi que la TV.")}</li>
                  <li>{tr("Vise le code avec l'appareil photo : la télécommande s'ouvre dans le navigateur (ajoute-la à l'écran d'accueil pour la garder).")}</li>
                  <li>{tr("Pour envoyer un film depuis l'app Media Hub du téléphone : Réglages → Ma TV, puis tape l'adresse et le code ci-dessous.")}</li>
                </ol>
                <div className="tv-code">
                  <div><small>{tr("Adresse")}</small><b>{st.ip}:{st.port}</b></div>
                  <div><small>{tr("Code")}</small><b>{st.code}</b></div>
                </div>
              </>
            ) : (
              !busy && <p className="form-msg err">{tr("Pas de connexion Wi-Fi")}</p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Téléphone : adresse et code de la TV, pour « Lire sur la TV » */
function PhoneSide() {
  const s = useSettings();
  const cur = (() => {
    try {
      const u = new URL(s.tvAddress);
      return { address: u.host, code: u.searchParams.get('k') ?? '' };
    } catch {
      return { address: '', code: '' };
    }
  })();
  const [address, setAddress] = useState(cur.address);
  const [code, setCode] = useState(cur.code);
  const [state, setState] = useState<'idle' | 'testing' | 'ok' | 'err'>(s.tvAddress ? 'ok' : 'idle');
  const save = async () => {
    const url = tvUrl(address, code);
    if (!url) {
      setState('err');
      return;
    }
    setState('testing');
    const ok = await pingTv(url);
    setState(ok ? 'ok' : 'err');
    if (ok) {
      setSetting('tvAddress', url);
      toast(tr("TV ajoutée : « Lire sur la TV » est disponible dans le menu des films et épisodes"), 'ok');
    }
  };
  return (
    <div className="page">
      <TopBar back title={tr("Ma TV")} />
      <div className="page-head">
        <h1 className="page-title">{tr("Ma TV")}</h1>
        <p className="page-sub">{tr("Envoie un film ou un épisode du téléphone vers l'app Media Hub de ta TV (Fire TV, Android TV), sans Chromecast. Il reprend au même endroit.")}</p>
      </div>
      <div style={{ padding: '0 var(--pad)' }}>
        <p className="muted" style={{ fontSize: '.88rem', margin: '12px 0 18px', padding: '10px 12px', borderRadius: 12, background: 'var(--surface-2)' }}>{tr("Sur la TV : Réglages → Télécommande sur le téléphone. L'adresse et le code y sont affichés.")}</p>
        <div className="form" style={{ padding: 0 }}>
          <div className="field">
            <label htmlFor="tv-addr">{tr("Adresse")}</label>
            <input id="tv-addr" inputMode="url" autoCapitalize="off" autoComplete="off" spellCheck={false} placeholder="192.168.1.20:8740" value={address} onChange={(e) => { setAddress(e.target.value); setState('idle'); }} />
          </div>
          <div className="field">
            <label htmlFor="tv-code">{tr("Code")}</label>
            <input id="tv-code" autoCapitalize="off" autoComplete="off" spellCheck={false} placeholder="k7m2pq" value={code} onChange={(e) => { setCode(e.target.value.trim().toLowerCase()); setState('idle'); }} />
          </div>
        </div>
        {state === 'err' && <p className="form-msg err" style={{ margin: '12px 0 0' }}>{tr("TV injoignable : vérifie que l'app est ouverte et sur le même Wi-Fi")}</p>}
        {state === 'ok' && s.tvAddress && <p className="form-msg ok" style={{ margin: '12px 0 0' }}><Icon name="check" size={16} /> {tr("TV connectée")}</p>}
        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <button className="btn btn-primary" disabled={state === 'testing' || !address.trim()} onClick={() => void save()}>
            {state === 'testing' ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Enregistrer")}
          </button>
          {s.tvAddress && (
            <button className="btn btn-soft" onClick={() => { setSetting('tvAddress', ''); setAddress(''); setCode(''); setState('idle'); }}>
              {tr("Oublier")}
            </button>
          )}
        </div>
        {s.tvAddress && <SendToTv />}
      </div>
    </div>
  );
}

/** Profils, serveurs, réglages et historique envoyés à la TV, puis synchronisation de l'historique */
function SendToTv() {
  const s = useSettings();
  const link = useStore(linkStore);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'' | 'send' | 'sync'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const run = async (what: 'send' | 'sync') => {
    setBusy(what);
    setMsg(null);
    ctrl.current = new AbortController();
    try {
      if (what === 'send') await sendEverything(setCode, ctrl.current.signal);
      else await syncWithTv();
      setMsg({ ok: true, text: what === 'send' ? tr("Tout est sur la TV : elle redémarre avec tes profils") : tr("Historique et Ma liste à jour sur les deux appareils") });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
      setCode('');
    }
  };
  return (
    <section style={{ marginTop: 34 }}>
      <h2 style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0 0 6px' }}>{tr("Mêmes profils sur la TV")}</h2>
      <p className="page-sub" style={{ padding: 0, margin: '0 0 14px' }}>{tr("Envoie tes profils, tes serveurs avec leurs comptes, tes réglages et ton historique à la TV. Tout est chiffré et reste sur ton Wi-Fi.")}</p>
      {code ? (
        <div className="qc-box" ref={(el) => el?.scrollIntoView({ block: 'center' })}>
          <div className="qc-label">{tr("Le même code est affiché sur la TV")}</div>
          <div className="qc-code">{code}</div>
          <div className="hint">{tr("Vérifie que les deux codes sont identiques, puis choisis Accepter sur la TV.")}</div>
          <button className="btn btn-soft btn-sm" onClick={() => ctrl.current?.abort()}>{tr("Annuler")}</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-accent" disabled={!!busy} onClick={() => void run('send')}>{busy === 'send' ? <div className="spinner sm" /> : <Icon name="upload" size={18} />} {tr("Envoyer à la TV")}</button>
          {link.key && <button className="btn btn-soft" disabled={!!busy} onClick={() => void run('sync')}>{busy === 'sync' ? <div className="spinner sm" /> : <Icon name="refresh" size={18} />} {tr("Synchroniser l'historique")}</button>}
        </div>
      )}
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'err'}`} role="status" style={{ margin: '12px 0 0' }}>{msg.text}</p>}
      {link.key && (
        <div className="settings-card" style={{ marginTop: 16 }}>
          <button className="setting" role="switch" aria-checked={s.tvSync} onClick={() => setSetting('tvSync', !s.tvSync)}>
            <div className="ico" style={{ background: 'var(--surface-4)' }}><Icon name="refresh" size={19} /></div>
            <div className="b"><div className="t">{tr("Synchroniser au lancement")}</div><div className="s">{tr("Historique, Ma liste, notes et moments, quand la TV est allumée sur le même Wi-Fi")}</div></div>
            <span className={`switch ${s.tvSync ? 'on' : ''}`} />
          </button>
        </div>
      )}
    </section>
  );
}
