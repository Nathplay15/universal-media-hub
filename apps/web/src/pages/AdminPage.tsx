import { useEffect, useState } from 'react';
import { providerFor } from '../direct/engine';
import { fullDisk } from '../lib/serverWatch';
import { fmtBytes } from '../lib/downloads';
import { navigate } from '../lib/router';
import type { AdminSession, DirectProvider, DiskSpace } from '../direct/types';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const clock = (s?: number) => {
  if (s === undefined) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, '0')}` : `${m} min`;
};

/** Raccourcis d'administration Jellyfin : qui regarde quoi, arrêter une lecture, scanner les bibliothèques */
export function AdminPage({ sourceId }: { sourceId: string }) {
  const [p, setP] = useState<DirectProvider | null>(null);
  const [state, setState] = useState<'loading' | 'denied' | 'ok' | string>('loading');
  const [sessions, setSessions] = useState<AdminSession[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [disks, setDisks] = useState<DiskSpace[]>([]);
  useEffect(() => {
    if (p?.disks) void p.disks().then(setDisks).catch(() => {});
  }, [p]);

  useEffect(() => {
    let off = false;
    void providerFor(sourceId)
      .then(async (prov) => {
        if (!prov.isAdmin || !(await prov.isAdmin())) return !off && setState('denied');
        if (!off) {
          setP(prov);
          setState('ok');
        }
      })
      .catch((e: Error) => !off && setState(e.message));
    return () => {
      off = true;
    };
  }, [sourceId]);

  useEffect(() => {
    if (!p?.adminSessions) return;
    let off = false;
    const load = () => void p.adminSessions!().then((l) => !off && setSessions(l)).catch(() => {});
    load();
    const t = setInterval(load, 8000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [p]);

  const stop = async (s: AdminSession) => {
    if (!p?.adminStop || !confirm(tr("Arrêter la lecture de {0} sur {1} ?", [s.user || s.device, s.device]))) return;
    setBusy(s.id);
    try {
      if (p.adminMessage) await p.adminMessage(s.id, tr("La lecture a été arrêtée par un administrateur.")).catch(() => {});
      await p.adminStop(s.id);
      toast(tr("Lecture arrêtée"), 'ok');
      setSessions((l) => l?.map((x) => (x.id === s.id ? { ...x, title: undefined, canStop: false } : x)) ?? null);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const scan = async () => {
    if (!p?.adminScan) return;
    setBusy('scan');
    try {
      await p.adminScan();
      toast(tr("Scan des bibliothèques lancé sur le serveur"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const playing = sessions?.filter((s) => s.title) ?? [];
  const idle = sessions?.filter((s) => !s.title) ?? [];
  return (
    <div className="page">
      <TopBar back title={tr("Administration")} />
      <div className="page-head"><h1 className="page-title">{tr("Administration")}</h1><p className="page-sub">{tr("Ce qui se passe sur ton serveur Jellyfin en ce moment.")}</p></div>
      {state === 'loading' && <div className="center" style={{ padding: 40 }}><div className="spinner" /></div>}
      {state === 'denied' && <Empty icon="shield" title={tr("Réservé aux administrateurs")} text={tr("Ce compte Jellyfin n'est pas administrateur du serveur.")} />}
      {state !== 'loading' && state !== 'denied' && state !== 'ok' && <Empty icon="alert" title={tr("Serveur injoignable")} text={state} />}
      {state === 'ok' && (
        <>
          <div className="settings-group">
            <button className="btn btn-soft" style={{ width: '100%' }} disabled={busy === 'scan'} onClick={() => void scan()}>
              {busy === 'scan' ? <div className="spinner sm" /> : <Icon name="refresh" size={18} />} {tr("Scanner toutes les bibliothèques")}
            </button>
          </div>
          {disks.length > 0 && (
            <div className="settings-group">
              <h3>{tr("Disques")}</h3>
              {disks.map((d) => (
                <div key={d.path} className="setting">
                  <div className="b">
                    <div className="t">{d.path}</div>
                    <div className="s">{tr("{0} libres sur {1}", [fmtBytes(d.free), fmtBytes(d.total)])}</div>
                    <div className="progress-line" style={{ marginTop: 8 }}><div style={{ width: `${Math.round((1 - d.free / d.total) * 100)}%`, background: fullDisk([d]) ? 'var(--err)' : undefined }} /></div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="settings-group">
            <button className="btn btn-soft" style={{ width: '100%' }} onClick={() => navigate('/big')}><Icon name="folder" size={18} /> {tr("Titres lourds jamais vus")}</button>
          </div>
          <div className="settings-group">
            <h3>{tr("En lecture · {0}", [playing.length])}</h3>
            {sessions === null && <div className="center" style={{ padding: 20 }}><div className="spinner" /></div>}
            {sessions && !playing.length && <p className="page-sub" style={{ margin: '4px' }}>{tr("Personne ne regarde en ce moment.")}</p>}
            {playing.map((s) => (
              <div key={s.id} className="setting">
                <div className="ico" style={{ background: s.paused ? 'var(--surface-4)' : 'linear-gradient(135deg,#1fbf8f,#0b8f6a)' }}><Icon name={s.paused ? 'pause' : 'play'} size={18} /></div>
                <div className="b">
                  <div className="t">{s.title}</div>
                  <div className="s">{[s.user, `${s.device} (${s.client})`, s.position !== undefined && s.duration ? `${clock(s.position)} / ${clock(s.duration)}` : '', s.transcoding ? tr("transcodé") : tr("lecture directe")].filter(Boolean).join(' · ')}</div>
                </div>
                {s.canStop && (
                  <button className="btn btn-sm btn-soft" style={{ color: 'var(--err)' }} disabled={busy === s.id} onClick={() => void stop(s)}>
                    {busy === s.id ? <div className="spinner sm" /> : <Icon name="x" size={16} />} {tr("Arrêter")}
                  </button>
                )}
              </div>
            ))}
          </div>
          {idle.length > 0 && (
            <div className="settings-group">
              <h3>{tr("Connectés · {0}", [idle.length])}</h3>
              {idle.map((s) => (
                <div key={s.id} className="setting">
                  <div className="ico" style={{ background: 'var(--surface-4)' }}><Icon name="user" size={18} /></div>
                  <div className="b"><div className="t">{s.user || s.device}</div><div className="s">{`${s.device} · ${s.client}`}</div></div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <div style={{ height: 40 }} />
    </div>
  );
}
