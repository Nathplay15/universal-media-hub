import { useRef } from 'react';
import type { Library } from '@umh/types';
import { useApp } from '../App';
import { navigate, routes } from '../lib/router';
import { sourceMeta } from '../lib/sourceTypes';
import { gradientFor } from '../lib/format';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Empty, Notice } from '../ui/Empty';
import { addDeviceFiles } from '../direct/providers/files';
import { playItem } from '../lib/actions';
import { haptic } from '../lib/theme';
import { useStore } from '../lib/store';
import { canUseDownloads, downloadsStore } from '../lib/downloads';

const LIB_ICON: Record<string, string> = {
  movie: 'film', show: 'tv', album: 'disc', artist: 'user', channel: 'live', playlist: 'queue', collection: 'layers', podcast: 'podcast', book: 'headphones', folder: 'folder', video: 'film', track: 'music',
};

const LIB_LABEL: Record<string, string> = {
  movie: 'Films', show: 'Séries', album: 'Musique', artist: 'Artistes', channel: 'TV en direct', playlist: 'Playlists', collection: 'Collections', podcast: 'Podcasts', folder: 'Dossiers', video: 'Vidéos',
};

export function LibTile({ lib }: { lib: Library }) {
  const grad = lib.type === 'folder' ? sourceMeta(lib.sourceType).color : gradientFor(`${lib.type}${lib.name}`);
  return (
    <button
      className="lib-tile"
      onClick={() => {
        haptic();
        navigate(lib.type === 'channel' && lib.sourceType === 'iptv' ? `/live?source=${encodeURIComponent(lib.provider)}` : routes.library(lib.provider, lib.id));
      }}
    >
      <div className="glow" style={{ background: grad }} />
      <span className="ico" style={{ background: grad }}>
        <Icon name={LIB_ICON[lib.type] ?? 'folder'} size={20} />
      </span>
      <div style={{ minWidth: 0, position: 'relative' }}>
        <div className="n">{lib.name}</div>
        <div className="c">{lib.itemCount ? `${lib.itemCount} · ` : ''}{LIB_LABEL[lib.type] ?? 'Bibliothèque'}</div>
      </div>
    </button>
  );
}

export default function Libraries() {
  const { libraries, sources, libsLoading, errors, refresh } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const bySource = new Map<string, Library[]>();
  for (const l of libraries) {
    const arr = bySource.get(l.provider) ?? [];
    arr.push(l);
    bySource.set(l.provider, arr);
  }
  const hasIptv = sources.some((s) => s.type === 'iptv' && s.enabled);
  const hasSeerr = sources.some((s) => s.type === 'jellyseerr' && s.enabled);
  const hasDownloads = useStore(downloadsStore, (d) => Object.values(d).filter((x) => x.state === 'done').length);

  return (
    <div>
      <TopBar title="Explorer" right={<button className="icon-btn" onClick={() => refresh(true)} aria-label="Actualiser"><Icon name="refresh" size={20} className={libsLoading ? 'spin' : ''} /></button>} />
      <h1 className="page-title">Explorer</h1>
      <p className="page-sub">Toutes tes bibliothèques, toutes sources confondues.</p>

      <div className="lib-tiles" style={{ marginTop: 18 }}>
        {hasIptv && (
          <button className="lib-tile" onClick={() => navigate('/live')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#ff3b4e,#ff8a00)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#ff3b4e,#ff8a00)' }}><Icon name="live" size={20} /></span>
            <div><div className="n">TV en direct</div><div className="c">Guide des programmes</div></div>
          </button>
        )}
        {(canUseDownloads() || hasDownloads) && (
          <button className="lib-tile" onClick={() => navigate('/downloads')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#1fbf8f,#11998e)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#1fbf8f,#11998e)' }}><Icon name="download" size={20} /></span>
            <div><div className="n">Téléchargements</div><div className="c">{hasDownloads ? `${hasDownloads} titre(s) hors ligne` : 'Regarder sans connexion'}</div></div>
          </button>
        )}
        {hasSeerr && (
          <button className="lib-tile" onClick={() => navigate('/requests')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#6366f1,#a855f7)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#6366f1,#a855f7)' }}><Icon name="sparkles" size={20} /></span>
            <div><div className="n">Demandes</div><div className="c">Découvrir et demander</div></div>
          </button>
        )}
        <button className="lib-tile" onClick={() => fileRef.current?.click()}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#3a7bd5,#00d2ff)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#3a7bd5,#00d2ff)' }}><Icon name="phone" size={20} /></span>
          <div><div className="n">Fichiers du téléphone</div><div className="c">Ouvrir une vidéo ou un son</div></div>
        </button>
        <button className="lib-tile" onClick={() => navigate('/mylist?tab=history')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#8e2de2,#4a00e0)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#8e2de2,#4a00e0)' }}><Icon name="history" size={20} /></span>
          <div><div className="n">Historique</div><div className="c">Tout ce que tu as lu</div></div>
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="video/*,audio/*,.mkv,.avi,.mov,.flac,.m4a"
        multiple
        hidden
        onChange={(e) => {
          const files = e.target.files;
          if (!files?.length) return;
          const items = addDeviceFiles(files);
          void playItem(items[0], items);
          e.target.value = '';
        }}
      />

      {errors.length > 0 && (
        <Notice actions={<button className="btn btn-sm btn-soft" onClick={() => navigate(routes.settings('sources'))}>Gérer les sources</button>}>
          {errors.map((e) => <div key={e}>{e}</div>)}
        </Notice>
      )}

      {sources
        .filter((s) => s.enabled)
        .map((s) => {
          const libs = bySource.get(s.id) ?? [];
          const meta = sourceMeta(s.type);
          return (
            <section className="section" key={s.id}>
              <div className="section-head">
                <span className="source-ico" style={{ background: meta.color, width: 30, height: 30, borderRadius: 9, fontSize: '.62rem' }}>{meta.short}</span>
                <h2 className="section-title"><span>{s.name}</span></h2>
                {s.type === 'kodi' && (
                  <button className="section-more" onClick={() => navigate(routes.remote(s.id))}>
                    <Icon name="remote" size={16} /> Télécommande
                  </button>
                )}
              </div>
              {libs.length ? (
                <div className="lib-tiles">
                  {libs.map((l) => (
                    <LibTile key={`${l.provider}:${l.id}`} lib={l} />
                  ))}
                </div>
              ) : (
                <p className="page-sub">{libsLoading ? 'Chargement…' : 'Aucune bibliothèque disponible.'}</p>
              )}
            </section>
          );
        })}

      {!sources.length && !libsLoading && (
        <Empty icon="library" title="Aucune source" text="Ajoute un serveur, un partage réseau ou une playlist pour commencer.">
          <button className="btn btn-accent" onClick={() => navigate(routes.settings('add'))}><Icon name="plus" size={18} /> Ajouter une source</button>
        </Empty>
      )}
    </div>
  );
}
