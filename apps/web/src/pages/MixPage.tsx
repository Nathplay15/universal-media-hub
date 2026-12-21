import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { decorate } from '../direct/engine';
import { favoritesStore, historyStore, useStore } from '../lib/store';
import { isLocalMix, mixTracks, serverMix, type MixKind } from '../lib/mixes';
import { playQueue } from '../player/audioStore';
import { TopBar } from '../ui/Layout';
import { Tracks } from '../ui/Tracks';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { MixArt, mixInfo } from '../ui/MixTile';
import { tr } from '../i18n';

export default function MixPage({ kind }: { kind: MixKind }) {
  const history = useStore(historyStore);
  const favs = useStore(favoritesStore);
  const local = useMemo(() => (isLocalMix(kind) ? mixTracks(kind).map(decorate) : null), [kind, history, favs]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mix des serveurs : calculé une fois à l'ouverture (« Renouveler » en tire un autre)
  const [remote, setRemote] = useState<MediaItem[] | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (isLocalMix(kind)) return;
    let alive = true;
    setRemote(null);
    serverMix(kind)
      .then((r) => alive && setRemote(r.map(decorate)))
      .catch(() => alive && setRemote([]));
    return () => {
      alive = false;
    };
  }, [kind, nonce]);
  const items = local ?? remote ?? [];
  const loading = !local && remote === null;
  const info = mixInfo(kind);
  const parent: MediaItem = { id: `mix:${kind}`, provider: 'local', type: 'playlist', title: info.title };
  const shuffle = () => {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    playQueue(a, 0);
  };
  return (
    <div>
      <TopBar back title={info.title} />
      <div className="mix-head">
        <MixArt kind={kind} />
        <div>
          <h1 className="page-title" style={{ padding: 0 }}>{info.title}</h1>
          <p className="page-sub" style={{ padding: 0, marginTop: 6 }}>{info.sub}</p>
          {!loading && <p className="page-sub" style={{ padding: 0, marginTop: 4, fontWeight: 600 }}>{tr("{0} titres", [items.length])}</p>}
        </div>
      </div>
      {loading ? (
        <div className="center" style={{ padding: 50 }}><div className="spinner" /></div>
      ) : items.length ? (
        <>
          <div className="detail-actions">
            <button className="btn btn-accent" onClick={() => playQueue(items, 0)}><Icon name="play" size={20} /> {tr("Lire")}</button>
            <button className="btn btn-soft" onClick={shuffle}><Icon name="shuffle" size={18} /> {tr("Aléatoire")}</button>
            {!local && <button className="btn btn-soft" onClick={() => setNonce((n) => n + 1)}><Icon name="refresh" size={18} /> {tr("Renouveler")}</button>}
          </div>
          <div style={{ marginTop: 8 }}><Tracks items={items} parent={parent} /></div>
        </>
      ) : (
        <Empty icon="music" title={tr("Pas encore de titres")} text={info.empty} />
      )}
      <div style={{ height: 20 }} />
    </div>
  );
}
