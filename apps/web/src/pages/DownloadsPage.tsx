import { useEffect, useState } from 'react';
import { Downloads } from '../plugins';
import { canUseDownloads, downloadsStore, fmtBytes, refreshDownloads, removeDownload, type DownloadEntry } from '../lib/downloads';
import { useStore } from '../lib/store';
import { playItem } from '../lib/actions';
import { subLine } from '../lib/format';
import { TopBar } from '../ui/Layout';
import { Img } from '../ui/Img';
import { Icon } from '../ui/icons';
import { Empty } from '../ui/Empty';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const STATE: Record<DownloadEntry['state'], string> = { queued: tr("En attente"), running: tr("Téléchargement"), paused: tr("En pause (réseau)"), done: tr("Disponible hors ligne"), failed: tr("Échec") };

export default function DownloadsPage() {
  const all = useStore(downloadsStore);
  const list = Object.values(all).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const active = list.some((d) => d.state !== 'done' && d.state !== 'failed');
  const [space, setSpace] = useState<{ free: number; used: number } | null>(null);

  useEffect(() => {
    void refreshDownloads();
    if (canUseDownloads()) Downloads.space().then(setSpace).catch(() => {});
  }, [list.length]);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => void refreshDownloads(), 1500);
    return () => window.clearInterval(id);
  }, [active]);

  const del = async (d: DownloadEntry) => {
    await removeDownload(d.ref);
    toast(d.state === 'done' ? tr("Téléchargement supprimé") : tr("Téléchargement annulé"), 'ok');
  };

  return (
    <div className="page">
      <TopBar back title={tr("Téléchargements")} />
      <h1 className="page-title">{tr("Téléchargements")}</h1>
      <p className="page-sub">
        {space ? tr("{0} utilisés · {1} libres", [fmtBytes(space.used), fmtBytes(space.free)]) : tr("Films, séries, musique, livres audio et BD disponibles sans connexion.")}
      </p>
      {!list.length ? (
        <Empty icon="download" title={tr("Aucun téléchargement")} text={tr("Dans le menu « … » d'un film, d'un épisode, d'une saison ou d'un livre audio, choisis « Télécharger ».")} />
      ) : (
        <div style={{ marginTop: 14 }}>
          {list.map((d) => {
            const pct = d.total > 0 ? Math.min(d.estimated ? 99 : 100, (d.bytes / d.total) * 100) : 0;
            return (
              <div key={d.ref} className="list-item" style={{ alignItems: 'center' }}>
                <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left' }} onClick={() => (d.state === 'done' ? void playItem(d.item) : undefined)} disabled={d.state !== 'done'}>
                  <div className={`list-thumb ${d.item.type === 'track' || d.item.type === 'book' ? 'sq' : 'wide'}`}>
                    <Img src={d.item.thumb ?? d.item.poster} fallback={<Icon name="download" size={20} />} />
                  </div>
                  <div className="list-body">
                    <div className="list-title">{d.item.title}</div>
                    <div className="list-sub">{subLine(d.item)}</div>
                    <div className="list-sub" style={{ color: d.state === 'failed' ? 'var(--danger, #ff5a5f)' : d.state === 'done' ? 'var(--accent-2)' : undefined }}>
                      {STATE[d.state]}
                      {d.quality ? ` · ${d.quality}` : ''}
                      {d.state === 'done' ? ` · ${fmtBytes(d.bytes || d.total)}` : d.total > 0 && d.state !== 'failed' ? tr(" · {0} % de {1}", [Math.round(pct), `${d.estimated ? '≈ ' : ''}${fmtBytes(d.total)}`]) : ''}
                    </div>
                    {(d.state === 'running' || d.state === 'paused' || d.state === 'queued') && (
                      <div className="card-progress" style={{ position: 'static', marginTop: 6 }}><div style={{ width: `${pct}%` }} /></div>
                    )}
                  </div>
                </button>
                <button className="icon-btn" onClick={() => void del(d)} aria-label={d.state === 'done' ? tr("Supprimer") : tr("Annuler")}><Icon name={d.state === 'done' ? 'trash' : 'x'} size={19} /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
