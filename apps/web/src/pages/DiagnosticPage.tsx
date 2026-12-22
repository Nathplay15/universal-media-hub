import { useEffect, useState } from 'react';
import type { ProviderStatus } from '@umh/types';
import { checkSource, getSources } from '../direct/engine';
import { buildReport, clean, deviceLines, errorLog } from '../lib/diag';
import { shareText } from '../lib/share';
import { sourceMeta } from '../lib/sourceTypes';
import type { DirectSourceType } from '../direct/vault';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { locale, tr } from '../i18n';

type Result = ProviderStatus & { ms?: number };

/** État des serveurs, erreurs récentes et rapport à partager (sans adresse, compte ni titre) */
export default function DiagnosticPage() {
  const [list, setList] = useState<Result[] | null>(null);
  const [names, setNames] = useState<{ id: string; name: string; type: string }[]>([]);
  const [run, setRun] = useState(0);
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
  const share = async () => {
    const r = await shareText(buildReport(list ?? []), tr("Diagnostic Media Hub"));
    if (r === 'copied') toast(tr("Rapport copié"), 'ok');
  };
  return (
    <div className="page">
      <TopBar back title={tr("Diagnostic")} />
      <div className="page-head"><h1 className="page-title">{tr("Diagnostic")}</h1><p className="page-sub">{tr("De quoi comprendre un problème. Le rapport ne contient ni adresse, ni compte, ni mot de passe, ni titre regardé.")}</p></div>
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
