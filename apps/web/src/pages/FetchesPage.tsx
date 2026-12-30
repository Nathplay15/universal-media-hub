import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../App';
import { FetchClient, isFetcher, type Grab, type Grabs } from '../direct/providers/fetcher';
import { getSources } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import { fmtBytes } from '../lib/downloads';
import { navigate, routes } from '../lib/router';
import { tr } from '../i18n';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { TopBar } from '../ui/Layout';
import { toast } from '../ui/toast';

const STATE: Record<Grab['state'], () => string> = {
  running: () => tr("En cours"), paused: () => tr("En pause"), waiting: () => tr("En attente"), checking: () => tr("Vérification"), done: () => tr("Terminé"), failed: () => tr("Échec"),
};
const clock = (s: number) => (s >= 86400 ? tr("{0} j", [Math.round(s / 86400)]) : s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : tr("{0} min", [Math.max(1, Math.round(s / 60))]));

function Server({ source }: { source: DirectSource }) {
  const [got, setGot] = useState<Grabs>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const client = new FetchClient(source);
  const load = useCallback(() => new FetchClient(source).list().then((g) => { setGot(g); setError(''); }, (e: Error) => setError(e.message)), [source]);
  useEffect(() => {
    let live = true;
    let t = 0;
    // Une demande à la fois, et rien quand l'app n'est pas à l'écran
    const turn = async () => {
      if (!document.hidden) await load();
      if (live) t = window.setTimeout(() => void turn(), 3000);
    };
    void turn();
    return () => { live = false; window.clearTimeout(t); };
  }, [load]);
  const act = async (key: string, run: () => Promise<void>) => {
    setBusy(key);
    try { await run(); await load(); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(''); }
  };
  const open = got?.list.filter((g) => g.state !== 'done' && g.state !== 'failed') ?? [];
  const over = got?.list.filter((g) => g.state === 'done' || g.state === 'failed').slice(0, 20) ?? [];
  const row = (g: Grab) => (
    <div key={g.id} className="list-item" style={{ alignItems: 'center' }}>
      <div className="list-body">
        <div className="list-title">{g.title}</div>
        <div className="list-sub" style={{ color: g.state === 'failed' ? 'var(--danger, #ff5a5f)' : g.state === 'done' ? 'var(--accent-2)' : undefined }}>
          {[STATE[g.state](), g.error, g.state !== 'done' && g.state !== 'failed' ? `${Math.floor(g.part * 100)} %` : '', g.size > 0 ? fmtBytes(g.size) : '', g.speed > 0 ? `${fmtBytes(g.speed)}/s` : '', g.left ? tr("reste {0}", [clock(g.left)]) : ''].filter(Boolean).join(' · ')}
        </div>
        {g.state !== 'done' && g.state !== 'failed' && <div className="card-progress" style={{ position: 'static', marginTop: 6 }}><div style={{ width: `${g.part * 100}%` }} /></div>}
      </div>
      {g.state !== 'done' && g.state !== 'failed' && (
        <button className="icon-btn" disabled={!!busy} onClick={() => void act(g.id, () => client.pause(g.state !== 'paused', g))} aria-label={g.state === 'paused' ? tr("Reprendre") : tr("Pause")}><Icon name={g.state === 'paused' ? 'play' : 'pause'} size={19} /></button>
      )}
      <button className="icon-btn" disabled={!!busy} aria-label={tr("Retirer")} onClick={() => {
        if (window.confirm(g.state === 'done' ? tr("Retirer {0} de la liste ? Les fichiers restent sur le serveur.", [g.title]) : tr("Arrêter {0} et effacer ce qui est déjà téléchargé ?", [g.title]))) void act(g.id, () => client.remove(g));
      }}><Icon name="x" size={19} /></button>
    </div>
  );
  return (
    <section style={{ marginBottom: 26 }}>
      <div className="dl-album">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="list-title">{source.name}</div>
          <div className="list-sub" style={error ? { color: 'var(--danger, #ff5a5f)' } : undefined}>{error || (got ? open.length ? [tr("{0} en cours", [open.length]), got.speed > 0 ? `${fmtBytes(got.speed)}/s` : ''].filter(Boolean).join(' · ') : tr("Rien en cours") : tr("Chargement…"))}</div>
        </div>
        {open.length > 0 && <button className="btn btn-sm btn-soft" disabled={!!busy} onClick={() => void act('all', () => client.pause(!got!.paused))}><Icon name={got!.paused ? 'play' : 'pause'} size={16} /> {got!.paused ? tr("Tout reprendre") : tr("Tout mettre en pause")}</button>}
      </div>
      {!got && !error && <div className="center" style={{ padding: 30 }}><div className="spinner" /></div>}
      <div className="list">{open.map(row)}</div>
      {over.length > 0 && <><h2 className="section-title" style={{ margin: '18px var(--pad) 8px' }}>{tr("Terminés")}</h2><div className="list">{over.map(row)}</div></>}
    </section>
  );
}

/** Téléchargements du serveur (qBittorrent, SABnzbd) */
export default function FetchesPage() {
  const { sources } = useApp();
  const [list, setList] = useState<DirectSource[]>();
  useEffect(() => void getSources().then((l) => setList(l.filter((s) => isFetcher(s.type) && s.enabled))), [sources]);
  return (
    <div className="page">
      <TopBar back title={tr("Téléchargements du serveur")} />
      <h1 className="page-title">{tr("Téléchargements du serveur")}</h1>
      {!list ? <div className="center" style={{ padding: 30 }}><div className="spinner" /></div> : list.length ? <div style={{ marginTop: 18 }}>{list.map((s) => <Server key={s.id} source={s} />)}</div> : (
        <Empty icon="download" title={tr("Aucun serveur")} text={tr("Ajoute qBittorrent ou SABnzbd pour suivre ses téléchargements ici.")}><button className="btn btn-accent" onClick={() => navigate(`${routes.settings('add')}?type=qbittorrent`)}><Icon name="plus" size={18} /> {tr("Ajouter une source")}</button></Empty>
      )}
    </div>
  );
}
