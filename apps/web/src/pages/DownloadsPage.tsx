import { settingsStore } from '../lib/store';
import { useEffect, useState } from 'react';
import { Downloads } from '../plugins';
import { canUseDownloads, downloadsStore, myDownloads, fmtBytes, refreshDownloads, removeDownload, type DownloadEntry } from '../lib/downloads';
import { useStore } from '../lib/store';
import { isAudio, playItem } from '../lib/actions';
import { downloadItem } from '../lib/downloadActions';
import { playQueue } from '../player/audioStore';
import type { MediaItem } from '@umh/types';
import { subLine } from '../lib/format';
import { DeviceRecordings } from '../ui/Recordings';
import { Transfer } from '../ui/Transfer';
import { recorderStore } from '../lib/recorder';
import { TopBar } from '../ui/Layout';
import { Img } from '../ui/Img';
import { Icon } from '../ui/icons';
import { Empty } from '../ui/Empty';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const STATE: Record<DownloadEntry['state'], string> = { queued: tr("En attente"), running: tr("Téléchargement"), paused: tr("En pause (réseau)"), done: tr("Disponible hors ligne"), failed: tr("Échec") };

type Cat = 'all' | 'video' | 'music' | 'spoken' | 'comics';
const catOf = (it: MediaItem): Exclude<Cat, 'all'> =>
  it.type === 'comic' ? 'comics' : it.type === 'track' ? 'music' : it.type === 'book' || isAudio(it) ? 'spoken' : 'video';
const CATS: [Cat, () => string][] = [['all', () => tr("Tout")], ['video', () => tr("Films et séries")], ['music', () => tr("Musique")], ['spoken', () => tr("Livres audio et podcasts")], ['comics', () => tr("BD et livres")]];

/** Musique téléchargée, rangée par album */
function MusicOffline({ list, row }: { list: DownloadEntry[]; row: (d: DownloadEntry) => JSX.Element }) {
  const ready = list.filter((d) => d.state === 'done').map((d) => d.item);
  const albums = new Map<string, DownloadEntry[]>();
  for (const d of list) {
    const k = d.item.albumId ?? d.item.album ?? tr("Titres");
    albums.set(k, [...(albums.get(k) ?? []), d]);
  }
  const sorted = (ds: DownloadEntry[]) => [...ds].sort((a, b) => (a.item.seasonNumber ?? 0) - (b.item.seasonNumber ?? 0) || (a.item.episodeNumber ?? 0) - (b.item.episodeNumber ?? 0));
  return (
    <>
      {ready.length > 0 && (
        <div style={{ display: 'flex', gap: 10, padding: '0 var(--pad) 10px' }}>
          <button className="btn btn-sm btn-accent" onClick={() => playQueue(ready, 0)}><Icon name="play" size={16} /> {tr("Tout lire")}</button>
          <button className="btn btn-sm btn-soft" onClick={() => playQueue([...ready].sort(() => Math.random() - 0.5), 0)}><Icon name="shuffle" size={16} /> {tr("Aléatoire")}</button>
        </div>
      )}
      {[...albums.entries()].map(([k, ds]) => {
        const first = ds[0].item;
        const tracks = sorted(ds).filter((d) => d.state === 'done').map((d) => d.item);
        return (
          <div key={k} style={{ marginBottom: 12 }}>
            <div className="dl-album">
              <div className="list-thumb sq"><Img src={first.poster ?? first.thumb} fallback={<Icon name="disc" size={20} />} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="list-title">{first.album ?? tr("Titres")}</div>
                <div className="list-sub">{[first.artist, tr("{0} titre(s)", [ds.length])].filter(Boolean).join(' · ')}</div>
              </div>
              {tracks.length > 0 && <button className="icon-btn" onClick={() => playQueue(tracks, 0)} aria-label={tr("Lire l'album")}><Icon name="play" size={20} /></button>}
            </div>
            {sorted(ds).map(row)}
          </div>
        );
      })}
    </>
  );
}

export default function DownloadsPage() {
  const all = useStore(downloadsStore);
  const recs = useStore(recorderStore, (s) => s.list.length);
  const [cat, setCat] = useState<Cat>('all');
  const everything = myDownloads(all).sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const present = new Set(everything.map((d) => catOf(d.item)));
  const list = cat === 'all' ? everything : everything.filter((d) => catOf(d.item) === cat);
  const active = list.some((d) => d.state !== 'done' && d.state !== 'failed');
  const [space, setSpace] = useState<{ free: number; used: number } | null>(null);

  useEffect(() => {
    void refreshDownloads();
    if (canUseDownloads()) Downloads.space({ volume: settingsStore.get().downloadVolume }).then(setSpace).catch(() => {});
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
  const retry = async (d: DownloadEntry) => {
    await removeDownload(d.ref);
    await downloadItem(d.item);
  };

  const row = (d: DownloadEntry) => {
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
        {d.state === 'failed' && <button className="icon-btn" onClick={() => void retry(d)} aria-label={tr("Réessayer")}><Icon name="refresh" size={19} /></button>}
        <button className="icon-btn" onClick={() => void del(d)} aria-label={d.state === 'done' ? tr("Supprimer") : tr("Annuler")}><Icon name={d.state === 'done' ? 'trash' : 'x'} size={19} /></button>
      </div>
    );
  };

  return (
    <div className="page">
      <TopBar back title={tr("Téléchargements")} />
      <h1 className="page-title">{tr("Téléchargements")}</h1>
      <p className="page-sub">
        {space ? tr("{0} utilisés · {1} libres", [fmtBytes(space.used), fmtBytes(space.free)]) : tr("Films, séries, musique, livres audio et BD disponibles sans connexion.")}
      </p>
      <Transfer />
      <DeviceRecordings />
      {!list.length ? recs > 0 ? null : (
        <Empty icon="download" title={tr("Aucun téléchargement")} text={tr("Dans le menu « … » d'un film, d'une série, d'un album, d'une playlist, d'un livre audio ou d'une BD, choisis « Télécharger ».")} />
      ) : (
        <div style={{ marginTop: 14 }}>
          {present.size > 1 && (
            <div className="chip-row" style={{ marginBottom: 12 }}>
              {CATS.filter(([c]) => c === 'all' || present.has(c)).map(([c, label]) => (
                <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{label()}</button>
              ))}
            </div>
          )}
          {cat === 'music' ? <MusicOffline list={list} row={row} /> : list.map(row)}
        </div>
      )}
    </div>
  );
}
