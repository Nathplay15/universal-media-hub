import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { createPlaylist, matchTracks, parsePlaylistFile, playlistSources, type PlaylistFile } from '../lib/playlistFile';
import { readableError } from '../direct/http';
import { navigate, routes } from '../lib/router';
import { shareText } from '../lib/share';
import { tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';

/** Playlist exportée d'une autre appli : titres retrouvés sur son serveur, puis playlist créée */
export default function ImportPlaylistPage() {
  const file = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const [sources, setSources] = useState<{ id: string; name: string }[] | null>(null);
  const [src, setSrc] = useState('');
  const [text, setText] = useState('');
  const [lists, setLists] = useState<PlaylistFile[]>([]);
  const [pick, setPick] = useState(0);
  const [name, setName] = useState('');
  const [done, setDone] = useState(0);
  const [found, setFound] = useState<(MediaItem | null)[] | null>(null);
  const [busy, setBusy] = useState(false);
  const list = lists[pick];
  useEffect(() => {
    void playlistSources().then((s) => {
      setSources(s);
      setSrc(s[0]?.id ?? '');
    });
    return () => void run.current++;
  }, []);
  const read = (n: string, t: string) => {
    try {
      const l = parsePlaylistFile(n, t);
      if (!l.length) throw new Error();
      setLists(l);
      setPick(0);
      setName(l[0].name);
      setFound(null);
    } catch {
      toast(tr("Aucun titre trouvé dans ce fichier"), 'err');
    }
  };
  const match = async () => {
    const me = ++run.current;
    setDone(0);
    setBusy(true);
    try {
      const r = await matchTracks(src, list.tracks, (n) => me === run.current && setDone(n), () => me !== run.current);
      if (me === run.current) setFound(r);
    } catch (e) {
      if (me === run.current) toast(readableError((e as Error).message), 'err');
    } finally {
      if (me === run.current) setBusy(false);
    }
  };
  const hits = (found ?? []).filter((x): x is MediaItem => !!x);
  const missing = found ? list.tracks.filter((_, i) => !found[i]) : [];
  const save = async () => {
    setBusy(true);
    try {
      const ref = await createPlaylist(name.trim() || tr("Nouvelle playlist"), [...new Set(hits.map((h) => h.id))]);
      toast(tr("Playlist créée : {0} titres", [hits.length]), 'ok');
      navigate(ref.endsWith(':') ? '/libraries' : routes.item(ref), true);
    } catch (e) {
      toast(readableError((e as Error).message), 'err');
      setBusy(false);
    }
  };
  return (
    <div className="page">
      <TopBar back title={tr("Importer une playlist")} />
      <h1 className="page-title">{tr("Importer une playlist")}</h1>
      <p className="page-sub">{tr("Un fichier exporté de Spotify, Deezer, Apple Music… (CSV, M3U, JSON, XSPF) ou une liste « Artiste - Titre ». Les titres sont retrouvés sur ton serveur.")}</p>
      {sources && !sources.length ? <Empty icon="queue" title={tr("Aucune source de musique avec des playlists")} text={tr("Jellyfin, Emby, Plex ou Subsonic / Navidrome.")} /> : !list ? (
        <div className="form stack">
          <button className="btn btn-accent" onClick={() => file.current?.click()}><Icon name="folder" size={18} /> {tr("Choisir un fichier")}</button>
          <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr("…ou colle ici une liste : Artiste - Titre, une ligne par morceau")} aria-label={tr("Liste de titres")} />
          <button className="btn btn-soft" disabled={!text.trim()} onClick={() => read(`${tr("Playlist importée")}.txt`, text)}>{tr("Utiliser cette liste")}</button>
          <input ref={file} type="file" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void f.text().then((t) => read(f.name, t));
          }} />
        </div>
      ) : (
        <>
          <div className="form stack">
            {lists.length > 1 && (
              <select value={pick} disabled={busy} onChange={(e) => { setPick(+e.target.value); setName(lists[+e.target.value].name); setFound(null); }} aria-label={tr("Playlist")}>
                {lists.map((l, i) => <option key={i} value={i}>{l.name} ({l.tracks.length})</option>)}
              </select>
            )}
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label={tr("Nom de la playlist")} />
            {sources && sources.length > 1 && (
              <select value={src} disabled={busy} onChange={(e) => { setSrc(e.target.value); setFound(null); }} aria-label={tr("Serveur")}>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            {!found ? (
              <button className="btn btn-accent" disabled={busy || !src} onClick={() => void match()}>{busy ? <><div className="spinner sm" /> {done} / {list.tracks.length}</> : <><Icon name="search" size={18} /> {tr("Retrouver les {0} titres", [list.tracks.length])}</>}</button>
            ) : (
              <button className="btn btn-accent" disabled={busy || !hits.length} onClick={() => void save()}>{busy ? <div className="spinner sm" /> : <Icon name="plus" size={18} />} {tr("Créer la playlist · {0}", [hits.length])}</button>
            )}
            <button className="btn btn-soft" onClick={() => { run.current++; setBusy(false); setLists([]); setFound(null); }}>{tr("Autre fichier")}</button>
          </div>
          {missing.length > 0 && (
            <section className="section">
              <div className="section-head"><h2 className="section-title"><span>{tr("Introuvables · {0}", [missing.length])}</span></h2><button className="section-more" onClick={() => void shareText(missing.map((m) => `${m.artist ? `${m.artist} - ` : ''}${m.title}`).join('\n'), tr("Titres introuvables"))}><Icon name="share" size={16} /> {tr("Partager")}</button></div>
              <div className="list">{missing.slice(0, 100).map((m, i) => <div key={i} className="list-item"><div className="list-body"><div className="list-title">{m.title}</div><div className="list-sub">{m.artist}</div></div></div>)}</div>
            </section>
          )}
          {hits.length > 0 && (
            <section className="section">
              <div className="section-head"><h2 className="section-title"><span>{tr("Retrouvés · {0}", [hits.length])}</span></h2></div>
              <div className="list">{hits.slice(0, 100).map((h, i) => (
                <div key={i} className="list-item">
                  <div className="list-thumb sq"><Img src={h.poster} fallback={<Icon name="music" size={18} />} /></div>
                  <div className="list-body"><div className="list-title">{h.title}</div><div className="list-sub">{[h.artist, h.album].filter(Boolean).join(' · ')}</div></div>
                </div>
              ))}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
