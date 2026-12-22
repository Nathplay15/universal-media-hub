import { useEffect, useState } from 'react';
import { finishSpotifyLogin, playOnSpotify, spotifyAuth, spotifyLibrary, type SpotifyEntry, type SpotifyKind } from '../lib/spotify';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Empty } from '../ui/Empty';
import { SkeletonList } from '../ui/Skeleton';
import { toast } from '../ui/toast';

export default function SpotifyPage({ params }: { params: URLSearchParams }) {
  const on = useStore(spotifyAuth, (a) => !!a);
  const [kind, setKind] = useState<SpotifyKind>('playlist');
  const [list, setList] = useState<SpotifyEntry[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const state = params.get('state') ?? '';

  // Retour du navigateur après l'autorisation
  useEffect(() => {
    if (!state) return;
    finishSpotifyLogin({ code: params.get('code') ?? '', state, error: params.get('error') ?? '' })
      .then(() => toast(tr("Connecté à Spotify"), 'ok'))
      .catch((e: Error) => toast(e.message, 'err'))
      .finally(() => navigate('/spotify', true));
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!on) return;
    let alive = true;
    setList(null);
    setErr('');
    spotifyLibrary(kind).then((l) => alive && setList(l)).catch((e: Error) => { if (alive) { setList([]); setErr(e.message); } });
    return () => { alive = false; };
  }, [on, kind]);

  const play = async (e: SpotifyEntry) => {
    const d = await playOnSpotify(e);
    if (d) toast(tr("Lecture sur {0}", [d]), 'ok');
  };
  const t = q.trim().toLowerCase();
  const shown = list?.filter((e) => !t || `${e.title} ${e.sub}`.toLowerCase().includes(t));
  return (
    <div className="page yt-page">
      <TopBar back title="Spotify" />
      <div className="page-head"><h1 className="page-title">Spotify</h1><p className="page-sub">{tr("Ta bibliothèque ici, la musique dans l'app Spotify.")}</p></div>
      {!on ? (
        state ? <SkeletonList /> : <Empty icon="music" title={tr("Spotify n'est pas connecté")}><button className="btn btn-accent" onClick={() => navigate('/settings/services')}>{tr("Connecter Spotify")}</button></Empty>
      ) : (
        <>
          <div className="chip-row" style={{ marginBottom: 12, paddingInline: 0 }}>
            {([['playlist', tr("Playlists")], ['album', tr("Albums")], ['show', tr("Podcasts")]] as const).map(([k, l]) => <button key={k} className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{l}</button>)}
          </div>
          {!!list && list.length > 12 && (
            <div className="searchbar" style={{ height: 46, marginBottom: 12 }}>
              <Icon name="search" size={20} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Filtrer")} />
            </div>
          )}
          {!shown ? <SkeletonList /> : shown.length ? shown.map((e) => (
            <button key={e.uri} className="list-item" onClick={() => void play(e)}>
              <div className="list-thumb sq"><Img src={e.image} fallback={<Icon name="music" size={20} />} /></div>
              <div className="list-body"><div className="list-title">{e.title}</div><div className="list-sub">{e.sub}</div></div>
              <Icon name="play" size={18} />
            </button>
          )) : <Empty icon={err ? 'alert' : 'music'} title={err || tr("Rien ici pour le moment")} />}
        </>
      )}
    </div>
  );
}
