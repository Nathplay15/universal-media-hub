import { useEffect, useState } from 'react';
import type { ProviderStatus } from '@umh/types';
import { checkSource, getSources } from '../direct/engine';
import { buildReport, clean, deviceLines, errorLog } from '../lib/diag';
import { capFor, levelFor, measureSpeed } from '../lib/speedTest';
import { readableError } from '../direct/http';
import { setSetting, useSettings } from '../lib/store';
import { shareText } from '../lib/share';
import { sourceMeta } from '../lib/sourceTypes';
import type { DirectSourceType } from '../direct/vault';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { DeviceTests } from '../ui/DeviceTests';
import { locale, tr } from '../i18n';

type Speed = { busy?: boolean; mbps?: number; error?: string };
type Result = ProviderStatus & { ms?: number };

/** Sources qui ont des vidéos à lire (pas les chaînes : la mesure couperait l'abonnement) */
const WITH_VIDEO: string[] = ['jellyfin', 'emby', 'plex', 'kodi', 'webdav', 'smb', 'ftp', 'sftp', 'dlna', 'immich'];
const fmtMbps = (n: number) => `${n >= 10 ? Math.round(n) : n.toLocaleString(locale, { maximumFractionDigits: 1 })} Mb/s`;

/** État des serveurs, erreurs récentes et rapport à partager (sans adresse, compte ni titre) */
export default function DiagnosticPage() {
  const [list, setList] = useState<Result[] | null>(null);
  const [names, setNames] = useState<{ id: string; name: string; type: string }[]>([]);
  const [run, setRun] = useState(0);
  const [tests, setTests] = useState<string[]>([]);
  const [speed, setSpeed] = useState<Record<string, Speed>>({});
  const busy = Object.values(speed).some((x) => x.busy);
  const test = (id: string) => {
    const put = (v: Speed) => setSpeed((x) => ({ ...x, [id]: v }));
    put({ busy: true });
    measureSpeed(id, (mbps) => put({ busy: true, mbps })).then((r) => put({ mbps: r.mbps })).catch((e: Error) => put({ error: readableError(e.message) }));
  };
  useEffect(() => {
    let off = false;
    setList(null);
    void getSources().then(async (all) => {
      setNames(all.map((s) => ({ id: s.id, name: s.name, type: s.type })));
      const out = await Promise.all(all.map(async (s) => {
        const t = performance.now();
        const st = await checkSource(s);
        return { ...st, ms: Math.round(performance.now() - t) };
      }));
      if (!off) setList(out);
    });
    return () => {
      off = true;
    };
  }, [run]);
  const maxBitrate = useSettings().maxBitrate;
  const share = async () => {
    const r = await shareText(buildReport(list ?? [], tests), tr("Diagnostic Media Hub"));
    if (r === 'copied') toast(tr("Rapport copié"), 'ok');
  };
  return (
    <div className="page">
      <TopBar back title={tr("Tester mon appareil")} />
      <div className="page-head"><h1 className="page-title">{tr("Tester mon appareil")}</h1><p className="page-sub">{tr("Serveurs, image, son, notifications et enregistrement, essayés un par un. Le rapport ne contient ni adresse, ni compte, ni mot de passe, ni titre regardé.")}</p></div>
      <div className="settings-group" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn btn-accent" disabled={!list} onClick={() => void share()}><Icon name="share" size={18} /> {tr("Partager le rapport")}</button>
        <button className="btn btn-soft" disabled={!list} onClick={() => setRun(run + 1)}><Icon name="refresh" size={18} /> {tr("Refaire les tests")}</button>
      </div>
      <div className="settings-group">
        <h3>{tr("Sources")}</h3>
        <div className="settings-card">
          {names.map((n) => {
            const st = list?.find((x) => x.id === n.id);
            return (
              <div key={n.id} className="setting">
                <div className="b"><div className="t">{n.name}</div><div className="s">{sourceMeta(n.type as DirectSourceType).label}{st?.enabled && !st.healthy && st.error ? ` · ${st.error}` : ''}</div></div>
                <div className="v">{!st ? <div className="spinner sm" /> : !st.enabled ? tr("Désactivée") : st.healthy ? <span className="status ok">{st.ms} ms</span> : <span className="status err">{tr("Erreur")}</span>}</div>
              </div>
            );
          })}
          {!names.length && <div className="setting"><div className="b"><div className="t">{tr("Aucune source")}</div></div></div>}
        </div>
      </div>
      {!!list?.some((x) => x.healthy && WITH_VIDEO.includes(x.type)) && (
        <div className="settings-group">
          <h3>{tr("Vitesse de la connexion")}</h3>
          <div className="settings-card">
            {list.filter((x) => x.healthy && WITH_VIDEO.includes(x.type)).map((x) => {
              const sp = speed[x.id];
              const cap = sp?.mbps && !sp.busy ? capFor(sp.mbps) : undefined;
              return (
                <div key={x.id} className="setting" style={{ flexWrap: 'wrap' }}>
                  <div className="b">
                    <div className="t">{x.name}</div>
                    <div className="s">{sp?.error ?? (sp?.mbps ? `${fmtMbps(sp.mbps)}${sp.busy ? '…' : ` · ${tr("{0} sans attente", [levelFor(sp.mbps).label])}`}` : tr("Lit une vraie vidéo pendant quelques secondes"))}</div>
                  </div>
                  <button className="btn btn-soft btn-sm" disabled={busy} onClick={() => test(x.id)}>{sp?.busy ? <div className="spinner sm" /> : <Icon name="gauge" size={16} />} {tr("Tester")}</button>
                  {cap !== undefined && cap !== maxBitrate && (cap > 0 || maxBitrate > 0) && (
                    <button className="btn btn-accent btn-sm" onClick={() => { setSetting('maxBitrate', cap); toast(tr("Qualité réglée"), 'ok'); }}>{cap ? tr("Limiter à {0}", [fmtMbps(cap / 1e6)]) : tr("Revenir à la qualité d'origine")}</button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <DeviceTests onLines={setTests} />
      <div className="settings-group">
        <h3>{tr("Appareil")}</h3>
        <div className="settings-card">{deviceLines().map(([k, v]) => <div key={k} className="setting"><div className="b"><div className="t">{tr(k)}</div></div><div className="v">{v}</div></div>)}</div>
      </div>
      <div className="settings-group">
        <h3>{tr("Erreurs récentes")}</h3>
        <div className="settings-card">
          {errorLog.slice(0, 15).map((e, i) => <div key={i} className="setting"><div className="b"><div className="s" style={{ overflowWrap: 'anywhere' }}>{new Date(e.at).toLocaleTimeString(locale)} · {clean(e.text)}</div></div></div>)}
          {!errorLog.length && <div className="setting"><div className="b"><div className="t">{tr("Aucune depuis l'ouverture de l'app")}</div></div></div>}
        </div>
      </div>
      <div style={{ height: 40 }} />
    </div>
  );
}
