import { Extra } from '../ui/Extra';
import { wordsStore } from '../lib/words';
import { spotifyAuth } from '../lib/spotify';
import { useRef } from 'react';
import type { Library } from '@umh/types';
import { useApp } from '../App';
import { navigate, routes } from '../lib/router';
import { sourceMeta } from '../lib/sourceTypes';
import { gradientFor } from '../lib/format';
import { TopBar } from '../ui/Layout';
import { showTogether, useCanTogether } from '../ui/Together';
import { isKids, listProfiles } from '../lib/profiles';
import { Icon } from '../ui/icons';
import { Empty, Notice } from '../ui/Empty';
import { addDeviceFiles, nativePickerAvailable, pickDeviceFiles } from '../direct/providers/files';
import { playItem } from '../lib/actions';
import { haptic } from '../lib/theme';
import { useStore } from '../lib/store';
import { canUseDownloads, downloadsStore, myDownloads } from '../lib/downloads';
import { castAvailable } from '../lib/cast';
import { alarmsAvailable } from '../lib/alarms';
import { heardStore } from '../lib/heard';
import { traktConnected } from '../lib/trakt';
import { partyAvailable } from '../lib/party';
import { tr } from '../i18n';

const LIB_ICON: Record<string, string> = {
  movie: 'film', show: 'tv', album: 'disc', artist: 'user', channel: 'live', playlist: 'queue', collection: 'layers', podcast: 'podcast', book: 'headphones', folder: 'folder', video: 'film', track: 'music', photo: 'image', game: 'gamepad',
};

const LIB_LABEL: Record<string, string> = {
  movie: tr("Films"), show: tr("Séries"), album: tr("Musique"), artist: tr("Artistes"), channel: tr("TV en direct"), playlist: tr("Playlists"), collection: tr("Collections"), podcast: tr("Podcasts"), folder: tr("Dossiers"), video: tr("Vidéos"), photo: tr("Photos"), game: tr("Jeux"),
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
        {(() => {
            // Pas de sous-titre qui répète le nom (« Films / Films »)
            const label = LIB_LABEL[lib.type] ?? tr("Bibliothèque");
            const sub = [lib.itemCount ? tr("{0} éléments", [lib.itemCount]) : '', label.toLowerCase() === lib.name.toLowerCase() ? '' : label].filter(Boolean).join(' · ');
            return sub ? <div className="c">{sub}</div> : null;
          })()}
      </div>
    </button>
  );
}

export default function Libraries() {
  const { libraries, sources, libsLoading, errors, refresh } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const together = useCanTogether() && !isKids;
  const bySource = new Map<string, Library[]>();
  for (const l of libraries) {
    const arr = bySource.get(l.provider) ?? [];
    arr.push(l);
    bySource.set(l.provider, arr);
  }
  const hasIptv = sources.some((s) => s.type === 'iptv' && s.enabled);
  const hasWords = useStore(wordsStore, (l) => l.length > 0);
  const hasSeerr = sources.some((s) => s.type === 'jellyseerr' && s.enabled);
  const hasFetch = !isKids && sources.some((s) => ['qbittorrent', 'sabnzbd'].includes(s.type) && s.enabled);
  const hasArr = sources.some((s) => ['sonarr', 'radarr', 'lidarr', 'readarr', 'jellyfin', 'emby'].includes(s.type) && s.enabled) || traktConnected();
  const hasSpotify = useStore(spotifyAuth, (a) => !!a);
  const heard = useStore(heardStore, (l) => l.length);
  const hasDownloads = useStore(downloadsStore, (d) => myDownloads(d).filter((x) => x.state === 'done').length);

  return (
    <div>
      <TopBar title={tr("Explorer")} right={<>{together && <button className="icon-btn" onClick={() => showTogether()} aria-label={tr("Regarder à plusieurs")}><Icon name="users" size={20} /></button>}<button className="icon-btn" onClick={() => refresh(true)} aria-label={tr("Actualiser")}><Icon name="refresh" size={20} className={libsLoading ? 'spin' : ''} /></button></>} />
      <h1 className="page-title">{tr("Explorer")}</h1>
      <p className="page-sub">{tr("Toutes tes bibliothèques, toutes sources confondues.")}</p>

      <div className="lib-tiles" style={{ marginTop: 18 }}>
        {hasIptv && (
          <button className="lib-tile" onClick={() => navigate('/live')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#ff3b4e,#ff8a00)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#ff3b4e,#ff8a00)' }}><Icon name="live" size={20} /></span>
            <div><div className="n">{tr("TV en direct")}</div><div className="c">{tr("Guide des programmes")}</div></div>
          </button>
        )}
        {(canUseDownloads() || hasDownloads > 0) && (
          <button className="lib-tile" onClick={() => navigate('/downloads')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#1fbf8f,#11998e)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#1fbf8f,#11998e)' }}><Icon name="download" size={20} /></span>
            <div><div className="n">{tr("Téléchargements")}</div><div className="c">{hasDownloads ? tr("{0} titre(s) hors ligne", [hasDownloads]) : tr("Regarder sans connexion")}</div></div>
          </button>
        )}
        <Extra>
        {hasWords && (
          <button className="lib-tile" onClick={() => navigate('/words')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#00c6ff,#0072ff)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#00c6ff,#0072ff)' }}><Icon name="cc" size={20} /></span>
            <div><div className="n">{tr("Mes mots")}</div><div className="c">{tr("Appris en regardant, à réviser")}</div></div>
          </button>
        )}
        <button className="lib-tile" onClick={() => navigate('/discover')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#f953c6,#7c5cff)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#f953c6,#7c5cff)' }}><Icon name="sparkles" size={20} /></span>
          <div><div className="n">{tr("Découvrir l'app")}</div><div className="c">{tr("Ce que tu n'as pas encore essayé")}</div></div>
        </button>
        {hasSeerr && (
          <button className="lib-tile" onClick={() => navigate('/requests')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#6366f1,#a855f7)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#6366f1,#a855f7)' }}><Icon name="sparkles" size={20} /></span>
            <div><div className="n">{tr("Demandes")}</div><div className="c">{tr("Découvrir et demander")}</div></div>
          </button>
        )}
        {hasFetch && (
          <button className="lib-tile" onClick={() => navigate('/fetches')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#2f67ba,#5ba0f2)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#2f67ba,#5ba0f2)' }}><Icon name="download" size={20} /></span>
            <div><div className="n">{tr("Téléchargements du serveur")}</div><div className="c">{tr("Ce qui arrive, pause et reprise")}</div></div>
          </button>
        )}
        {hasArr && (
          <button className="lib-tile" onClick={() => navigate('/calendar')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#00ccff,#0077b6)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#00ccff,#0077b6)' }}><Icon name="clock" size={20} /></span>
            <div><div className="n">{tr("Agenda")}</div><div className="c">{tr("Prochaines sorties")}</div></div>
          </button>
        )}
        {libraries.some((l) => l.type === 'movie' || l.type === 'show') && (
          <>
            <button className="lib-tile" onClick={() => navigate('/choose')}>
              <div className="glow" style={{ background: 'linear-gradient(135deg,#ff5f8f,#ff9966)' }} />
              <span className="ico" style={{ background: 'linear-gradient(135deg,#ff5f8f,#ff9966)' }}><Icon name="heart" size={20} /></span>
              <div><div className="n">{tr("On regarde quoi ?")}</div><div className="c">{tr("Choisir à plusieurs")}</div></div>
            </button>
            {listProfiles().length > 1 && (
              <button className="lib-tile" onClick={() => navigate('/wishes')}>
                <div className="glow" style={{ background: 'linear-gradient(135deg,#ec4899,#8b5cf6)' }} />
                <span className="ico" style={{ background: 'linear-gradient(135deg,#ec4899,#8b5cf6)' }}><Icon name="users" size={20} /></span>
                <div><div className="n">{tr("Envies de la famille")}</div><div className="c">{tr("Proposer et voter")}</div></div>
              </button>
            )}
            <button className="lib-tile" onClick={() => navigate('/week')}>
              <div className="glow" style={{ background: 'linear-gradient(135deg,#36d1dc,#5b86e5)' }} />
              <span className="ico" style={{ background: 'linear-gradient(135deg,#36d1dc,#5b86e5)' }}><Icon name="bell" size={20} /></span>
              <div><div className="n">{tr("Cette semaine")}</div><div className="c">{tr("Les nouveautés")}</div></div>
            </button>
            {!isKids && (
              <button className="lib-tile" onClick={() => navigate('/challenges')}>
                <div className="glow" style={{ background: 'linear-gradient(135deg,#f7b733,#fc4a1a)' }} />
                <span className="ico" style={{ background: 'linear-gradient(135deg,#f7b733,#fc4a1a)' }}><Icon name="star" size={20} /></span>
                <div><div className="n">{tr("Défis")}</div><div className="c">{tr("Sagas, pays, décennies")}</div></div>
              </button>
            )}
          </>
        )}
        {alarmsAvailable() && !isKids && (
          <button className="lib-tile" onClick={() => navigate('/alarms')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#ffb75e,#ed8f03)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#ffb75e,#ed8f03)' }}><Icon name="clock" size={20} /></span>
            <div><div className="n">{tr("Réveil")}</div><div className="c">{tr("Radio ou playlist")}</div></div>
          </button>
        )}
        {castAvailable() && (
          <button className="lib-tile" onClick={() => navigate('/remotes')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#7c5cff,#2fb5ff)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#7c5cff,#2fb5ff)' }}><Icon name="remote" size={20} /></span>
            <div><div className="n">{tr("Télécommande")}</div><div className="c">{tr("Télé, Kodi, diffusion")}</div></div>
          </button>
        )}
        {heard > 0 && (
          <button className="lib-tile" onClick={() => navigate('/heard')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#f7971e,#ffd200)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#f7971e,#ffd200)' }}><Icon name="radio" size={20} /></span>
            <div><div className="n">{tr("Entendu à la radio")}</div><div className="c">{tr("{0} titres", [heard])}</div></div>
          </button>
        )}
        </Extra>
        <button className="lib-tile" onClick={() => navigate('/podcasts')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#8e2de2,#c86dd7)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#8e2de2,#c86dd7)' }}><Icon name="podcast" size={20} /></span>
          <div><div className="n">{tr("Podcasts")}</div><div className="c">{tr("Découvrir et s'abonner")}</div></div>
        </button>
        <Extra>
        {libraries.some((l) => l.type === 'show' || l.type === 'movie') && (
          <button className="lib-tile" onClick={() => navigate('/home-tv')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#ff512f,#dd2476)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#ff512f,#dd2476)' }}><Icon name="tv" size={20} /></span>
            <div><div className="n">{tr("Mes chaînes")}</div><div className="c">{tr("Tes séries comme à la télé")}</div></div>
          </button>
        )}
        <button className="lib-tile" onClick={() => navigate('/sleep')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#373b88,#0f1b4c)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#373b88,#0f1b4c)' }}><Icon name="moon" size={20} /></span>
          <div><div className="n">{tr("Pour dormir")}</div><div className="c">{tr("Pluie, vagues, histoire du soir")}</div></div>
        </button>
        {libraries.some((l) => l.type === 'album') && (
          <>
        {partyAvailable() && (
          <button className="lib-tile" onClick={() => navigate('/party')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#7f5af0,#2cb67d)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#7f5af0,#2cb67d)' }}><Icon name="headphones" size={20} /></span>
            <div><div className="n">{tr("Écouter à plusieurs")}</div><div className="c">{tr("La même musique partout")}</div></div>
          </button>
        )}
        <button className="lib-tile" onClick={() => navigate('/quiz')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#f953c6,#b91d73)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#f953c6,#b91d73)' }}><Icon name="disc" size={20} /></span>
          <div><div className="n">{tr("Quiz musical")}</div><div className="c">{tr("Avec tes titres, à plusieurs")}</div></div>
        </button>
            {!isKids && (
        <button className="lib-tile" onClick={() => navigate('/import-playlist')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#02aab0,#00cdac)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#02aab0,#00cdac)' }}><Icon name="upload" size={20} /></span>
          <div><div className="n">{tr("Importer une playlist")}</div><div className="c">{tr("Depuis un fichier")}</div></div>
        </button>
            )}
          </>
        )}
        {!isKids && (
          <button className="lib-tile" onClick={() => navigate('/youtube')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#ff4e45,#c3002f)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#ff4e45,#c3002f)' }}><Icon name="play" size={20} /></span>
            <div><div className="n">YouTube</div><div className="c">{tr("Chaînes suivies et recherche")}</div></div>
          </button>
        )}
        {!isKids && hasSpotify && (
          <button className="lib-tile" onClick={() => navigate('/spotify')}>
            <div className="glow" style={{ background: 'linear-gradient(135deg,#1ed760,#0f7f3f)' }} />
            <span className="ico" style={{ background: 'linear-gradient(135deg,#1ed760,#0f7f3f)' }}><Icon name="music" size={20} /></span>
            <div><div className="n">Spotify</div><div className="c">{tr("Playlists, albums et podcasts")}</div></div>
          </button>
        )}
        <button
          className="lib-tile"
          onClick={() => {
            // App Android : sélecteur natif (fichiers gardés d'un lancement à l'autre, vidéo lue par ExoPlayer)
            if (nativePickerAvailable())
              void pickDeviceFiles()
                .then((items) => { if (items.length) void playItem(items[0], items); })
                .catch(() => fileRef.current?.click());
            else fileRef.current?.click();
          }}
        >
          <div className="glow" style={{ background: 'linear-gradient(135deg,#3a7bd5,#00d2ff)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#3a7bd5,#00d2ff)' }}><Icon name="phone" size={20} /></span>
          <div><div className="n">{tr("Fichiers du téléphone")}</div><div className="c">{tr("Ouvrir une vidéo ou un son")}</div></div>
        </button>
        <button className="lib-tile" onClick={() => navigate('/books')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#b45309,#f59e0b)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#b45309,#f59e0b)' }}><Icon name="book-open" size={20} /></span>
          <div><div className="n">{tr("Mes livres")}</div><div className="c">{tr("EPUB, PDF et BD du téléphone")}</div></div>
        </button>
        <button className="lib-tile" onClick={() => navigate('/games')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#db2777,#7c3aed)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#db2777,#7c3aed)' }}><Icon name="gamepad" size={20} /></span>
          <div><div className="n">{tr("Mes jeux")}</div><div className="c">{tr("Jeux rétro du téléphone, sans serveur")}</div></div>
        </button>
        </Extra>
        <button className="lib-tile" onClick={() => navigate('/mylist?tab=history')}>
          <div className="glow" style={{ background: 'linear-gradient(135deg,#8e2de2,#4a00e0)' }} />
          <span className="ico" style={{ background: 'linear-gradient(135deg,#8e2de2,#4a00e0)' }}><Icon name="history" size={20} /></span>
          <div><div className="n">{tr("Historique")}</div><div className="c">{tr("Tout ce que tu as regardé et écouté")}</div></div>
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
        <Notice actions={<button className="btn btn-sm btn-soft" onClick={() => navigate(routes.settings('sources'))}>{tr("Gérer les sources")}</button>}>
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
                    <Icon name="remote" size={16} /> {tr("Télécommande")}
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
                <p className="page-sub">{libsLoading ? tr("Chargement…") : tr("Aucune bibliothèque disponible.")}</p>
              )}
            </section>
          );
        })}

      {!sources.length && !libsLoading && (
        <Empty icon="library" title={tr("Aucune source")} text={tr("Ajoute un serveur, un partage réseau ou une playlist pour commencer.")}>
          <button className="btn btn-accent" onClick={() => navigate(routes.settings('add'))}><Icon name="plus" size={18} /> {tr("Ajouter une source")}</button>
        </Empty>
      )}
    </div>
  );
}
