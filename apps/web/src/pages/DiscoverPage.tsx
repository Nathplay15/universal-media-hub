import { Capacitor } from '@capacitor/core';
import type { Library } from '@umh/types';
import { useApp } from '../App';
import { castAvailable } from '../lib/cast';
import { alarmsAvailable } from '../lib/alarms';
import { canUseDownloads } from '../lib/downloads';
import { guestAvailable } from '../lib/guest';
import { listProfiles } from '../lib/profiles';
import { navigate, routes } from '../lib/router';
import { createStore, settingsStore, useStore } from '../lib/store';
import { remoteKeysAvailable } from '../lib/remoteKeys';
import { voiceReady, listenAndRun } from '../lib/voice';
import { tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { useEffect, useState } from 'react';

/** Fonctions déjà ouvertes depuis cette page */
export const triedStore = createStore<string[]>('umh_tried', []);

interface Tip { id: string; group: string; icon: string; title: string; text: string; to?: string; run?: () => void; on: boolean }

function tips(libs: Library[], types: Set<string>, voice: boolean): Tip[] {
  const has = (...t: Library['type'][]) => libs.some((l) => t.includes(l.type));
  const video = has('movie', 'show');
  const music = has('album');
  const live = has('channel');
  const s = settingsStore.get();
  const v = tr("Films et séries");
  const m = tr("Musique et livres");
  const t = tr("Télé");
  const c = tr("Confort");
  return [
    { id: 'voice', group: c, icon: 'mic', title: tr("Commander à la voix"), text: tr("Dis « mets Arte », « avance de 5 minutes » ou « sous-titres en anglais »."), run: () => void listenAndRun(), on: voice },
    { id: 'choose', group: v, icon: 'heart', title: tr("On regarde quoi ?"), text: tr("Chacun fait défiler les affiches ; il ne reste que ce qui plaît à tous."), to: '/choose', on: video },
    { id: 'wishes', group: v, icon: 'users', title: tr("Envies de la famille"), text: tr("Chaque profil propose et vote."), to: '/wishes', on: video && listProfiles().length > 1 },
    { id: 'plain', group: v, icon: 'search', title: tr("Chercher avec des phrases"), text: tr("Écris par exemple « film d'action de moins de 2 h des années 90 »."), to: routes.search(tr("film d'action de moins de 2 h")), on: video },
    { id: 'learn', group: v, icon: 'cc', title: tr("Apprendre une langue"), text: tr("Pendant une vidéo, touche un mot du sous-titre : il est traduit, et tu peux le revoir plus tard."), to: '/words', on: video },
    { id: 'marathon', group: v, icon: 'clock', title: tr("Marathon"), text: tr("Sur une saga : l'heure de fin, les pauses, et tout s'enchaîne."), to: '/libraries', on: has('collection') || video },
    { id: 'week', group: v, icon: 'bell', title: tr("Cette semaine"), text: tr("Ce qui est arrivé sur tes serveurs."), to: '/week', on: video },
    { id: 'challenges', group: v, icon: 'star', title: tr("Défis"), text: tr("Finir une saga, dix films d'un même pays…"), to: '/challenges', on: video },
    { id: 'hometv', group: v, icon: 'tv', title: tr("Mes chaînes"), text: tr("Tes séries et films passent comme à la télé, à toute heure."), to: '/home-tv', on: video },
    { id: 'ratings', group: v, icon: 'link', title: tr("Notes, bandes-annonces et casting"), text: tr("Avec une clé TMDB gratuite, les fiches sont bien plus riches."), to: routes.settings('services'), on: video && !s.tmdbKey },
    { id: 'tonight', group: t, icon: 'live', title: tr("Films de ce soir"), text: tr("Les films de tes chaînes, avec leur note."), to: '/tonight', on: live },
    { id: 'words', group: t, icon: 'search', title: tr("Enregistrer par mot-clé"), text: tr("Une équipe ou un acteur : tout ce qui en parle est enregistré."), to: '/live', on: live },
    { id: 'multi', group: t, icon: 'grid', title: tr("Mosaïque"), text: tr("Jusqu'à 4 chaînes à la fois : appui long sur une chaîne."), to: '/live', on: live },
    { id: 'buttons', group: t, icon: 'remote', title: tr("Boutons de la télécommande"), text: tr("Un appui long ouvre ta chaîne préférée ou une page"), to: '/buttons', on: remoteKeysAvailable() },
    { id: 'mix', group: m, icon: 'music', title: tr("Mix du moment"), text: tr("Matin, sport, concentration, soirée ou fête, avec ta musique."), to: '/mix/moment-evening', on: music },
    { id: 'jukebox', group: m, icon: 'users', title: tr("File de soirée"), text: tr("Tes invités ajoutent des titres et votent pour le prochain."), to: '/jukebox', on: music && guestAvailable() },
    { id: 'party', group: m, icon: 'headphones', title: tr("Écouter à plusieurs"), text: tr("La même musique sur plusieurs téléphones."), to: '/party', on: music },
    { id: 'quiz', group: m, icon: 'disc', title: tr("Quiz musical"), text: tr("Reconnais tes propres titres, à plusieurs."), to: '/quiz', on: music },
    { id: 'eq', group: m, icon: 'sliders', title: tr("Égaliseur"), text: tr("Un son réglé pour chaque casque ou enceinte."), to: routes.settings('music'), on: music },
    { id: 'phonemusic', group: m, icon: 'phone', title: tr("Musique de l'appareil"), text: tr("Tout ce qui est déjà sur ce téléphone ou sa carte, par album et par artiste."), to: `${routes.settings('add')}?type=phonemusic`, on: Capacitor.isNativePlatform() && !types.has('phonemusic') },
    { id: 'books', group: m, icon: 'book-open', title: tr("Objectif de lecture"), text: tr("Un temps de lecture par jour, et tes jours de suite."), to: '/books', on: true },
    { id: 'podcasts', group: m, icon: 'podcast', title: tr("Podcasts"), text: tr("Des milliers d'émissions gratuites, sans compte."), to: '/podcasts', on: !types.has('podcast') },
    { id: 'sleep', group: c, icon: 'moon', title: tr("Pour dormir"), text: tr("Pluie, vagues, ou une histoire qui s'éteint doucement."), to: '/sleep', on: true },
    { id: 'alarm', group: c, icon: 'clock', title: tr("Réveil"), text: tr("Avec une radio ou une playlist."), to: '/alarms', on: alarmsAvailable() },
    { id: 'games', group: c, icon: 'gamepad', title: tr("Mes jeux"), text: tr("Jeux rétro, avec des téléphones comme manettes."), to: '/games', on: true },
    { id: 'guest', group: c, icon: 'users', title: tr("Mode invité"), text: tr("Tes invités proposent un titre avec un code, sans rien installer."), to: routes.settings('guest'), on: guestAvailable() },
    { id: 'cast', group: c, icon: 'cast', title: tr("Lire sur un autre appareil"), text: tr("Chromecast, télé DLNA, Kodi, ou l'app sur la télé."), to: '/remotes', on: castAvailable() },
    { id: 'offline', group: c, icon: 'download', title: tr("Hors ligne"), text: tr("Sur une série, garde toujours les prochains épisodes sur l'appareil."), to: routes.settings('downloads'), on: canUseDownloads() && video },
    { id: 'profiles', group: c, icon: 'shield', title: tr("Profil enfant"), text: tr("Bibliothèques choisies, temps d'écran et heure du coucher."), to: routes.settings('profiles'), on: !listProfiles().some((p) => p.kids) },
    { id: 'home', group: c, icon: 'sliders', title: tr("Personnaliser l'accueil"), text: tr("Masque ou déplace chaque rangée."), to: '/?edit=1', on: true },
    { id: 'fetches', group: c, icon: 'download', title: tr("Téléchargements du serveur"), text: tr("Ajoute qBittorrent ou SABnzbd pour suivre ses téléchargements ici."), to: '/fetches', on: types.has('sonarr') || types.has('radarr') || types.has('qbittorrent') || types.has('sabnzbd') },
    { id: 'backup', group: c, icon: 'upload', title: tr("Sauvegarde automatique"), text: tr("Réglages et sources gardés chaque semaine, chiffrés."), to: routes.settings('data'), on: true },
  ].filter((x) => x.on);
}

/** Ce que l'app sait faire avec les sources de cette personne, à essayer */
export default function DiscoverPage() {
  const { libraries, sources } = useApp();
  const tried = useStore(triedStore);
  const [voice, setVoice] = useState(false);
  useEffect(() => void voiceReady().then(setVoice), []);
  const all = tips(libraries, new Set(sources.map((s) => s.type)), voice);
  const done = all.filter((x) => tried.includes(x.id)).length;
  const open = (x: Tip) => {
    triedStore.set((l) => (l.includes(x.id) ? l : [...l, x.id]));
    if (x.run) x.run();
    else navigate(x.to!);
  };
  return (
    <div className="page">
      <TopBar back title={tr("Découvrir l'app")} />
      <h1 className="page-title">{tr("Découvrir l'app")}</h1>
      <p className="page-sub">{tr("{0} fonctions pour tes sources, {1} déjà essayées.", [all.length, done])}</p>
      <div className="saga-bar" style={{ margin: '12px var(--pad) 0' }}><div style={{ width: `${(done / Math.max(1, all.length)) * 100}%` }} /></div>
      {[...new Set(all.map((x) => x.group))].sort((a, b) => +(a === tr("Confort")) - +(b === tr("Confort"))).map((g) => (
        <section className="section" key={g}>
          <div className="section-head"><h2 className="section-title"><span>{g}</span></h2></div>
          <div className="list">
            {all.filter((x) => x.group === g).map((x) => (
              <button key={x.id} className="list-item" onClick={() => open(x)}>
                <div className="list-thumb"><Icon name={x.icon} size={22} /></div>
                <div className="list-body"><div className="list-title">{x.title}</div><div className="list-sub wrap">{x.text}</div></div>
                <div className="list-right"><Icon name={tried.includes(x.id) ? 'check' : 'chevron-right'} size={18} /></div>
              </button>
            ))}
          </div>
        </section>
      ))}
      <div style={{ height: 30 }} />
    </div>
  );
}
