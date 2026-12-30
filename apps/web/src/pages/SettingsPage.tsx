import { Extra } from '../ui/Extra';
import { remoteKeysAvailable } from '../lib/remoteKeys';
import { SPOTIFY_REDIRECT, spotifyAuth, spotifyLogin, spotifyLogout } from '../lib/spotify';
import { testYoutubeKey } from '../lib/youtube';
import { Logo } from '../ui/Logo';
import { canSelfUpdate, checkForUpdate, liveBundle, resetLiveBundle, updatePrefs, type UpdateInfo } from '../lib/updates';
import { UpdateSheet } from '../ui/UpdateSheet';
import { APP_VERSION } from '../lib/version';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import type { ProviderStatus } from '@umh/types';
import { deleteSource, getSources, invalidateLibraries, listSourceStatuses, onSourcesChanged, reorderSources, saveSource } from '../direct/engine';
import { saveSources, type DirectSource, type DirectSourceType } from '../direct/vault';
import PodcastsPage from './PodcastsPage';
import PairPage from './PairPage';
import DiagnosticPage from './DiagnosticPage';
import { HOST_CHANGED } from '../direct/providers/files';
import { searchSettings } from '../lib/settingsIndex';
import { applyThemeCode, themeCode } from '../lib/themeShare';
import { shareText } from '../lib/share';
import { giveTime } from '../lib/family';
import { kidTitles, setKidTitle } from '../lib/kidTitles';
import { showNews } from '../ui/WhatsNew';
import TvLinkPage from './TvLinkPage';
import { normalizeMac, wakeSource } from '../lib/wol';
import { jellyfinQuickConnect } from '../direct/providers/jellyfin';
import { plexLinkCode } from '../direct/providers/plex';
import { openExternal } from '../lib/external';
import { testTmdbKey } from '../lib/tmdb';
import { testDogKey } from '../lib/dogdie';
import { anilistAuthUrl, anilistName, malAuthUrl, malLogin, malVerifier, readToken } from '../lib/anime';
import { testOmdbKey } from '../lib/omdb';
import { lastfmLogin, testListenbrainz } from '../lib/scrobble';
import { mobileDataStore, monthKey } from '../lib/travel';
import { biometricAvailable } from '../lib/biometric';
import { weekOf } from '../lib/screenTime';
import { AdminPage } from './AdminPage';
import HistoryCopyPage from './HistoryCopyPage';
import { dismissAsk, kidAsksStore } from '../lib/kidAsks';
import { KNOWN_PLAYERS, listExternalPlayers, RETURNS_POSITION } from '../player/external';
import { weatherFor, weatherIcon } from '../lib/weather';
import { traktLogin, traktLogout } from '../lib/trakt';
import { simklLogin, simklLogout } from '../lib/simkl';
import { cloudSync } from '../lib/cloudSync';
import { osSaveAccount } from '../lib/opensubtitles';
import { Dlna, Downloads, LanFiles } from '../plugins';
import { EqualizerSheet } from '../ui/Equalizer';
import { EQ_PRESETS } from '../lib/equalizer';
import { httpText } from '../direct/http';
import { imgDiag, plainImageUrl, redactUrl } from '../lib/imgDiag';
import { wallpaperAccent } from '../lib/theme';
import { ACCENTS, BACKUP_KEYS, clearHistory, setSetting, useSettings, useStore, type Settings } from '../lib/store';
import { completeServerUrl, FIELD_LABELS, SERVER_PORTS, SOURCE_TYPES, sourceMeta, type Field, type SourceTypeMeta } from '../lib/sourceTypes';
import { back, navigate, routes } from '../lib/router';
import { haptic } from '../lib/theme';
import GuestPage from './GuestPage';
import { guestAvailable } from '../lib/guest';
import { haConnect, haEntities, haRun, haStore, haToken, type HaEntity, type HaMoment } from '../lib/homeAssistant';
import { useApp } from '../App';
import { applyBackup, backupStore, buildBackup, decryptBackup, encryptBackup, isEncrypted, REMOTE_NAME, restoreFromWebdav, saveBackupConfig, uploadBackup } from '../lib/backup';
import { Icon } from '../ui/icons';
import { TopBar } from '../ui/Layout';
import { toast } from '../ui/toast';
import { canUseDownloads, fmtBytes } from '../lib/downloads';
import { isLocked, relock, unlock } from '../lib/parental';
import { tr, locale, LANGUAGES } from '../i18n';
import { PinPad } from '../ui/PinPad';
import { hashPin } from '../lib/pin';
import { addKidsProfile, profileSettings, setProfileSetting, addProfile, currentProfile, currentProfileId, deleteProfile, isKids, listProfiles, MAIN, pkey, switchProfile, updateProfile, type Profile } from '../lib/profiles';
import { ProfileAvatar, squarePhoto } from '../ui/ProfilePicker';

const currentProfileName = () => (listProfiles().length > 1 ? currentProfile().name || tr("Principal") : undefined);

export { APP_VERSION };

/* --------------------------------------------------------------- Briques UI */

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="settings-group">
      {title && <h3>{title}</h3>}
      <div className="settings-card">{children}</div>
    </div>
  );
}

function Row({ icon, color, title, sub, value, onClick, children }: { icon?: string; color?: string; title: ReactNode; sub?: ReactNode; value?: ReactNode; onClick?: () => void; children?: ReactNode }) {
  const inner = (
    <>
      {icon && <div className="ico" style={{ background: color ?? 'var(--surface-4)' }}><Icon name={icon} size={19} /></div>}
      <div className="b">
        <div className="t">{title}</div>
        {sub && <div className="s">{sub}</div>}
      </div>
      {children}
      {value !== undefined && <div className="v">{value}{onClick && <Icon name="chevron-right" size={18} />}</div>}
      {value === undefined && onClick && !children && <div className="v"><Icon name="chevron-right" size={18} /></div>}
    </>
  );
  return onClick ? <button className="setting" onClick={onClick}>{inner}</button> : <div className="setting">{inner}</div>;
}

function Toggle<K extends keyof Settings>({ k, title, sub, icon, color }: { k: K; title: string; sub?: string; icon?: string; color?: string }) {
  const s = useSettings();
  const on = !!s[k];
  return (
    <button className="setting" role="switch" aria-checked={on} onClick={() => { haptic(8); setSetting(k, !on as Settings[K]); }}>
      {icon && <div className="ico" style={{ background: color ?? 'var(--surface-4)' }}><Icon name={icon} size={19} /></div>}
      <div className="b">
        <div className="t">{title}</div>
        {sub && <div className="s">{sub}</div>}
      </div>
      <span className={`switch ${on ? 'on' : ''}`} />
    </button>
  );
}

function Select<K extends keyof Settings>({ k, title, sub, options, icon, color }: { k: K; title: string; sub?: string; options: [Settings[K], string][]; icon?: string; color?: string }) {
  const s = useSettings();
  return (
    <label className="setting">
      {icon && <div className="ico" style={{ background: color ?? 'var(--surface-4)' }}><Icon name={icon} size={19} /></div>}
      <div className="b">
        <div className="t">{title}</div>
        {sub && <div className="s">{sub}</div>}
      </div>
      <select
        value={String(s[k])}
        onChange={(e) => {
          const opt = options.find(([v]) => String(v) === e.target.value);
          if (opt) setSetting(k, opt[0]);
        }}
      >
        {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select>
    </label>
  );
}

/** Emplacement des téléchargements : visible seulement s'il y a une carte SD */
function StorageSelect() {
  const [vols, setVols] = useState<{ index: number; removable: boolean; mounted: boolean; free: number }[]>([]);
  useEffect(() => {
    void Downloads.volumes().then((r) => setVols(r.items.filter((v) => v.mounted))).catch(() => {});
  }, []);
  if (vols.length < 2) return null;
  const label = (v: (typeof vols)[number]) => `${v.index === 0 ? tr("Téléphone") : v.removable ? tr("Carte SD") : tr("Stockage {0}", [v.index + 1])} · ${tr("{0} libres", [fmtBytes(v.free)])}`;
  return <Select k="downloadVolume" icon="folder" title={tr("Emplacement des téléchargements")} sub={tr("Les prochains téléchargements iront à cet endroit")} options={vols.map((v) => [v.index, label(v)])} />;
}

function SourceIcon({ meta, size = 46 }: { meta: SourceTypeMeta; size?: number }) {
  return <div className="source-ico" style={{ background: meta.color, width: size, height: size }}><Icon name={meta.icon} size={size * 0.48} /></div>;
}

/* ------------------------------------------------------------------- Page */

export default function SettingsPage({ section, params }: { section?: string; params: URLSearchParams }) {
  const [, setOpen] = useState(0);
  const hl = params.get('hl');
  // Venu de la recherche : le réglage est amené à l'écran et clignote
  useEffect(() => {
    if (!hl) return;
    let tries = 0;
    const t = window.setInterval(() => {
      const el = [...document.querySelectorAll<HTMLElement>('#main .t, #main h3')].find((x) => x.textContent?.trim() === hl);
      if (!el && ++tries < 20) return;
      window.clearInterval(t);
      const box = el?.closest<HTMLElement>('.setting') ?? el;
      box?.scrollIntoView({ block: 'center' });
      box?.classList.add('found-setting');
      if (box?.matches('button')) box.focus({ preventScroll: true });
    }, 100);
    return () => window.clearInterval(t);
  }, [hl, section]);
  if (isLocked()) return <PinGate onOk={() => setOpen((n) => n + 1)} />;
  if (section === 'parental') return <Parental />;
  if (section === 'profiles') return <ProfilesSection />;
  if (section === 'services') return <ServicesSection />;
  if (section === 'pair') return <PairPage />;
  if (section === 'guest') return <GuestPage />;
  if (section === 'tv') return <TvLinkPage />;
  if (section === 'admin') return <AdminPage sourceId={params.get('id') ?? ''} />;
  if (section === 'add') return params.get('type') ? <SourceEditor key={params.toString()} type={params.get('type') as DirectSourceType} prefill={{ baseUrl: params.get('url') ?? undefined, name: params.get('name') ?? undefined }} /> : <AddSource />;
  if (section === 'edit') return <SourceEditor id={params.get('id') ?? ''} />;
  if (section === 'appearance') return <Appearance />;
  if (section === 'playback') return <Playback />;
  if (section === 'music') return <MusicSettings />;
  if (section === 'downloads') return <DownloadSettings />;
  if (section === 'notifications') return <NotificationSettings />;
  if (section === 'data') return <DataSection />;
  if (section === 'watched') return <HistoryCopyPage />;
  if (section === 'podcasts') return <PodcastsPage />;
  if (section === 'about') return <About />;
  if (section === 'diagnostic') return <DiagnosticPage />;
  return <Overview />;
}

function Overview() {
  const s = useSettings();
  const [sources, setSources] = useState<DirectSource[]>([]);
  const [status, setStatus] = useState<Record<string, ProviderStatus>>({});
  const [reorder, setReorder] = useState(false);
  const [q, setQ] = useState('');
  const found = useMemo(() => searchSettings(q, tr), [q]);

  useEffect(() => {
    const load = () => {
      getSources().then(setSources).catch(() => {});
      listSourceStatuses()
        .then((l) => setStatus(Object.fromEntries(l.map((x) => [x.id, x]))))
        .catch(() => {});
    };
    load();
    return onSourcesChanged(load);
  }, []);

  const move = (i: number, d: number) => {
    const ids = sources.map((x) => x.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setSources((l) => {
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
    void reorderSources(ids);
  };

  return (
    <div className="page">
      <TopBar title={tr("Réglages")} />
      <div className="page-head">
        <h1 className="page-title">{tr("Réglages")}</h1>
      </div>

      <div className="settings-group">
        <div className="searchbar" style={{ margin: 0 }}>
          <Icon name="search" size={19} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chercher un réglage")} aria-label={tr("Chercher un réglage")} type="search" />
        </div>
        {q.trim() && (
          <div className="settings-card" style={{ marginTop: 10 }}>
            {found.map((x) => <Row key={x.section + x.title} title={x.title} sub={x.sub} onClick={() => navigate(`${routes.settings(x.section)}?hl=${encodeURIComponent(x.title)}`)} />)}
            {!found.length && <Row title={tr("Aucun réglage trouvé")} />}
          </div>
        )}
      </div>

      <div className="settings-group">
        <h3 style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>{tr("Mes sources")}</span>
          {sources.length > 1 && <button className="chip" style={{ height: 28 }} onClick={() => setReorder(!reorder)}>{reorder ? tr("Terminé") : tr("Réordonner")}</button>}
        </h3>
        <div className="settings-card">
          {sources.map((src, i) => {
            const meta = sourceMeta(src.type);
            const st = status[src.id];
            return (
              <div key={src.id} className="source-card">
                <button style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 0, textAlign: 'left' }} onClick={() => navigate(`${routes.settings('edit')}?id=${encodeURIComponent(src.id)}`)}>
                  <SourceIcon meta={meta} />
                  <div className="b" style={{ flex: 1, minWidth: 0 }}>
                    <div className="t" style={{ fontWeight: 700 }}>{src.name}</div>
                    <div className="s" style={{ fontSize: '.8rem', color: 'var(--text-3)', marginTop: 3, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span>{meta.label}</span>
                      {!src.enabled ? <span className="status wait">{tr("Désactivée")}</span> : !st ? <span className="status wait">{tr("Test…")}</span> : st.healthy ? <span className="status ok">{st.detail ?? tr("Connectée")}</span> : <span className="status err">{st.error ?? tr("Erreur")}</span>}
                    </div>
                  </div>
                </button>
                {reorder ? (
                  <div style={{ display: 'flex', gap: 2 }}>
                    <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tr("Monter")}><Icon name="chevron-up" size={20} /></button>
                    <button className="icon-btn" disabled={i === sources.length - 1} onClick={() => move(i, 1)} aria-label={tr("Descendre")}><Icon name="chevron-down" size={20} /></button>
                  </div>
                ) : (
                  <Icon name="chevron-right" size={18} />
                )}
              </div>
            );
          })}
          <button className="setting" onClick={() => navigate(routes.settings('add'))}>
            <div className="ico" style={{ background: 'var(--accent-grad)' }}><Icon name="plus" size={20} /></div>
            <div className="b"><div className="t">{tr("Ajouter une source")}</div><div className="s">{tr("Jellyfin, Plex, Kodi, IPTV, NAS, podcasts…")}</div></div>
            <Icon name="chevron-right" size={18} />
          </button>
        </div>
      </div>

      <Group title={tr("Facile")}>
        <Toggle k="simpleMode" icon="sun" color="linear-gradient(135deg,#38ef7d,#11998e)" title={tr("Mode simple")} sub={tr("Seulement l'essentiel : regarder, écouter, chercher. Le reste est caché, rien n'est perdu.")} />
        <Extra><Row icon="sparkles" color="linear-gradient(135deg,#f953c6,#7c5cff)" title={tr("Découvrir l'app")} sub={tr("Les fonctions utiles avec tes sources, à essayer")} onClick={() => navigate('/discover')} /></Extra>
      </Group>

      <Group title={tr("Personnalisation")}>
        <Row icon="palette" color="linear-gradient(135deg,#ff6b5b,#ec4899)" title={tr("Apparence")} sub={tr("Thème, couleur, taille des affiches")} value={s.theme === 'oled' ? 'OLED' : s.theme === 'light' ? tr("Clair") : s.theme === 'auto' ? tr("Auto") : tr("Sombre")} onClick={() => navigate(routes.settings('appearance'))} />
        <Row icon="play" color="linear-gradient(135deg,#7c5cff,#5b7cff)" title={tr("Lecture")} sub={tr("Qualité, sous-titres, épisode suivant, intro")} onClick={() => navigate(routes.settings('playback'))} />
        <Extra>
        <Row icon="music" color="linear-gradient(135deg,#ff6a88,#b06bff)" title={tr("Musique")} sub={tr("Égaliseur, fondu enchaîné, casque, voiture")} onClick={() => navigate(routes.settings('music'))} />
        {canUseDownloads() && <Row icon="download" color="linear-gradient(135deg,#1fbf8f,#11998e)" title={tr("Téléchargements")} sub={tr("Wi-Fi, qualité, emplacement, ménage")} onClick={() => navigate(routes.settings('downloads'))} />}
        <Row icon="bell" color="linear-gradient(135deg,#f5a524,#ff6b5b)" title={tr("Notifications")} sub={tr("Nouveaux épisodes, résumé, serveur en panne")} onClick={() => navigate(routes.settings('notifications'))} />
        </Extra>
        <Row icon="shield" color="linear-gradient(135deg,#1fbf8f,#0b8f6a)" title={tr("Contrôle parental")} sub={tr("Code, âge maximal des contenus")} value={s.parentalMaxAge ? tr("{0} ans", [s.parentalMaxAge]) : tr("Désactivé")} onClick={() => navigate(routes.settings('parental'))} />
        <Row icon="users" color="linear-gradient(135deg,#ff9a44,#fc6076)" title={tr("Profils")} sub={tr("Plusieurs personnes sur cet appareil, chacune avec ses comptes")} value={currentProfileName()} onClick={() => navigate(routes.settings('profiles'))} />
        <Extra>
        {Capacitor.isNativePlatform() && (document.documentElement.classList.contains('tv') ? (
          <Row icon="remote" color="linear-gradient(135deg,#7c5cff,#2fb5ff)" title={tr("Télécommande sur le téléphone")} sub={tr("Pilote la TV et envoie-lui des films depuis ton téléphone")} value={s.phoneRemote ? tr("Activée") : tr("Désactivée")} onClick={() => navigate(routes.settings('tv'))} />
        ) : (
          <Row icon="tv" color="linear-gradient(135deg,#7c5cff,#2fb5ff)" title={tr("Ma TV")} sub={tr("Envoyer un film du téléphone vers l'app sur la TV, sans Chromecast")} value={s.tvAddress ? tr("Connectée") : undefined} onClick={() => navigate(routes.settings('tv'))} />
        ))}
        {remoteKeysAvailable() && <Row icon="remote" color="linear-gradient(135deg,#f7971e,#ff5f6d)" title={tr("Boutons de la télécommande")} sub={tr("Un appui long ouvre ta chaîne préférée ou une page")} onClick={() => navigate('/buttons')} />}
        {guestAvailable() && <Row icon="users" color="linear-gradient(135deg,#11998e,#38ef7d)" title={tr("Mode invité")} sub={tr("Un QR code pour que tes invités proposent un titre, sans accès aux réglages")} onClick={() => navigate(routes.settings('guest'))} />}
        <Row icon="podcast" color="linear-gradient(135deg,#8e2de2,#c86dd7)" title={tr("Découvrir des podcasts")} sub={tr("Recherche et abonnement en un geste")} onClick={() => navigate('/podcasts')} />
        </Extra>
      </Group>

      <Group title={tr("Données")}>
        <Extra><Row icon="link" color="linear-gradient(135deg,#01b4e4,#90cea1)" title={tr("Services")} sub={tr("TMDB, OMDb, Trakt, Last.fm, ListenBrainz")} value={[s.tmdbKey && 'TMDB', s.omdbKey && 'OMDb', s.traktToken && 'Trakt', s.lastfmSession && 'Last.fm', s.listenbrainzToken && 'ListenBrainz'].filter(Boolean).join(' · ') || undefined} onClick={() => navigate(routes.settings('services'))} /></Extra>
        <Row icon="download" color="linear-gradient(135deg,#1fbf8f,#11998e)" title={tr("Sauvegarde et restauration")} sub={tr("Exporter réglages, historique, Ma liste et sources")} onClick={() => navigate(routes.settings('data'))} />
        <Row icon="bug" color="linear-gradient(135deg,#f5a524,#ff6b5b)" title={tr("Tester mon appareil")} sub={tr("Serveurs, image, son, notifications, rapport à partager")} onClick={() => navigate(routes.settings('diagnostic'))} />
        <Row icon="info" color="linear-gradient(135deg,#3a7bd5,#00d2ff)" title={tr("À propos")} value={`v${APP_VERSION}`} onClick={() => navigate(routes.settings('about'))} />
      </Group>
      <div style={{ height: 40 }} />
    </div>
  );
}

function TraktBlock() {
  const s = useSettings();
  const [code, setCode] = useState<{ code: string; url: string } | null>(null);
  const [ctrl, setCtrl] = useState<AbortController | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => ctrl?.abort(), [ctrl]);
  const login = async () => {
    const c = new AbortController();
    setCtrl(c);
    setErr(null);
    try {
      const name = await traktLogin((code, url) => setCode({ code, url }), c.signal);
      haptic(15);
      toast(name ? tr("Connecté à Trakt en tant que {0}", [name]) : tr("Connecté à Trakt"), 'ok');
    } catch (e) {
      if (!c.signal.aborted) setErr((e as Error).message);
    } finally {
      setCode(null);
      setCtrl(null);
    }
  };
  return (
    <Group title="Trakt">
      {s.traktToken ? (
        <>
          <Row icon="check-circle" color="linear-gradient(135deg,#ed1c24,#9f0f14)" title={tr("Connecté à Trakt")} sub={s.traktUser || undefined} />
          <Toggle k="traktScrobble" icon="check" title={tr("Envoyer les films et épisodes vus")} sub={tr("Ajoutés à ton historique Trakt à la fin de la lecture")} />
          <Toggle k="traktTwoWay" icon="refresh" title={tr("Synchroniser dans les deux sens")} sub={tr("Ce que tu vois ou notes ailleurs arrive ici, et ce que tu marques vu, non vu ou notes ici part sur Trakt")} />
          <Row icon="history" title={tr("Copier tout l'historique")} sub={tr("Trakt vers un serveur, ou un serveur vers Trakt")} onClick={() => navigate(routes.settings('watched'))} />
          <Row icon="x" title={tr("Se déconnecter de Trakt")} onClick={() => { traktLogout(); toast(tr("Déconnecté de Trakt"), 'info'); }} />
        </>
      ) : (
        <div className="setting" style={{ display: 'block' }}>
          <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Historique des films et épisodes vus, liste de suivi (dans Ma liste) et agenda de tes séries. Trakt demande à chacun de créer sa propre application, gratuite : trakt.tv → Settings → Your API Apps → New Application (Redirect uri : urn:ietf:wg:oauth:2.0:oob).")}</p>
          <div className="form">
            <div className="field">
              <label htmlFor="f-tcid">Client ID</label>
              <input id="f-tcid" value={s.traktClientId} onChange={(e) => setSetting('traktClientId', e.target.value.trim())} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </div>
            <div className="field">
              <label htmlFor="f-tsec">Client Secret</label>
              <input id="f-tsec" type="password" value={s.traktSecret} onChange={(e) => setSetting('traktSecret', e.target.value.trim())} autoComplete="off" />
            </div>
            {code ? (
              <div className="qc-box">
                <div className="qc-label">{tr("Code Trakt")}</div>
                <div className="qc-code">{code.code}</div>
                <div className="hint">{tr("Ouvre {0} sur n'importe quel appareil et saisis ce code. L'app attend la validation…", [code.url.replace(/^https?:\/\//, '')])}</div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => openExternal(code.url)}><Icon name="link" size={16} /> {code.url.replace(/^https?:\/\//, '')}</button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => ctrl?.abort()}>{tr("Annuler")}</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-accent" type="button" disabled={!s.traktClientId || !s.traktSecret} onClick={() => void login()}><Icon name="sparkles" size={16} /> {tr("Se connecter avec un code")}</button>
                <button className="btn btn-soft" type="button" onClick={() => openExternal('https://trakt.tv/oauth/applications/new')}><Icon name="link" size={16} /> trakt.tv</button>
              </div>
            )}
            {err && <div className="form-msg err" style={{ marginTop: 8 }}>{err}</div>}
          </div>
        </div>
      )}
    </Group>
  );
}

function SimklBlock() {
  const s = useSettings();
  const [code, setCode] = useState<{ code: string; url: string } | null>(null);
  const [ctrl, setCtrl] = useState<AbortController | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => ctrl?.abort(), [ctrl]);
  const login = async () => {
    const c = new AbortController();
    setCtrl(c);
    setErr(null);
    try {
      const name = await simklLogin((code, url) => setCode({ code, url }), c.signal);
      haptic(15);
      toast(name ? tr("Connecté à Simkl en tant que {0}", [name]) : tr("Connecté à Simkl"), 'ok');
    } catch (e) {
      if (!c.signal.aborted) setErr((e as Error).message);
    } finally {
      setCode(null);
      setCtrl(null);
    }
  };
  return (
    <Group title="Simkl">
      {s.simklToken ? (
        <>
          <Row icon="check-circle" color="linear-gradient(135deg,#0b0f10,#3c4a4d)" title={tr("Connecté à Simkl")} sub={s.simklUser || undefined} />
          <Toggle k="simklScrobble" icon="check" title={tr("Envoyer ce que tu regardes à Simkl")} sub={tr("Films, séries et anime, à la fin de la lecture ou quand tu les marques vus")} />
          <Row icon="history" title={tr("Copier tout l'historique")} sub={tr("Simkl vers un serveur, ou un serveur vers Simkl")} onClick={() => navigate(routes.settings('watched'))} />
          <Row icon="x" title={tr("Se déconnecter de Simkl")} onClick={() => { simklLogout(); toast(tr("Déconnecté de Simkl"), 'info'); }} />
        </>
      ) : (
        <div className="setting" style={{ display: 'block' }}>
          <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Historique des films, séries et anime vus. Simkl demande à chacun de créer sa propre application, gratuite : simkl.com → Settings → Developer, puis colle ici le Client ID.")}</p>
          <div className="form">
            <div className="field">
              <label htmlFor="f-simkl">Client ID</label>
              <input id="f-simkl" value={s.simklClientId} onChange={(e) => setSetting('simklClientId', e.target.value.trim())} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </div>
            {code ? (
              <div className="qc-box">
                <div className="qc-label">{tr("Code Simkl")}</div>
                <div className="qc-code">{code.code}</div>
                <div className="hint">{tr("Ouvre {0} sur n'importe quel appareil et saisis ce code. L'app attend la validation…", [code.url.replace(/^https?:\/\//, '')])}</div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => openExternal(code.url)}><Icon name="link" size={16} /> {code.url.replace(/^https?:\/\//, '')}</button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => ctrl?.abort()}>{tr("Annuler")}</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-accent" type="button" disabled={!s.simklClientId} onClick={() => void login()}><Icon name="sparkles" size={16} /> {tr("Se connecter avec un code")}</button>
                <button className="btn btn-soft" type="button" onClick={() => openExternal('https://simkl.com/settings/developer/')}><Icon name="link" size={16} /> simkl.com</button>
              </div>
            )}
            {err && <div className="form-msg err" style={{ marginTop: 8 }}>{err}</div>}
          </div>
        </div>
      )}
    </Group>
  );
}

/* ---------------------------------------------------------- Ajout de source */

const POPULAR: DirectSourceType[] = ['jellyfin', 'plex', 'emby', 'kodi'];

function AddSource() {
  const native = Capacitor.isNativePlatform();
  // Serveurs Jellyfin / Emby annoncés sur le Wi-Fi : un appui et l'adresse est déjà remplie
  const [found, setFound] = useState<{ id: string; type: DirectSourceType; name: string; address: string }[] | null>(native ? null : []);
  useEffect(() => {
    if (!native) return;
    // Jellyfin / Emby (port 7359), Plex (GDM) et Kodi (Zeroconf) cherchés en même temps
    const jf = Dlna.discoverJellyfin().then((r) => r.servers.map((s) => ({ id: s.id, type: (s.emby ? 'emby' : 'jellyfin') as DirectSourceType, name: s.name, address: s.address }))).catch(() => []);
    const other = (Capacitor.isPluginAvailable('Dlna') ? Dlna.discoverServers() : Promise.reject(new Error('n/a')))
      .then((r) => r.servers.map((s) => ({ id: `${s.type}:${s.address}`, type: s.type as DirectSourceType, name: s.name, address: s.address })))
      .catch(() => []);
    void Promise.all([jf, other]).then(([a, b]) => setFound([...a, ...b]));
  }, [native]);
  const open = (type: DirectSourceType, url?: string, name?: string) =>
    navigate(`${routes.settings('add')}?type=${type}${url ? `&url=${encodeURIComponent(url)}` : ''}${name ? `&name=${encodeURIComponent(name)}` : ''}`);
  const cats: [SourceTypeMeta['category'], string][] = [
    ['server', tr("Serveurs multimédia")],
    ['online', tr("En ligne")],
    ['network', tr("Réseau local et NAS")],
  ];
  return (
    <div className="page">
      <TopBar back title={tr("Ajouter une source")} />
      <div className="page-head">
        <h1 className="page-title">{tr("Ajouter une source")}</h1>
        <p className="page-sub">{tr("Tout passe directement de ton téléphone à tes serveurs : aucun intermédiaire, tes identifiants restent chiffrés sur l'appareil.")}</p>
      </div>
      {native && document.documentElement.classList.contains('tv') && (
        <div style={{ padding: '14px var(--pad) 0' }}>
          <button className="pair-entry" onClick={() => navigate(routes.settings('pair'))}>
            <span className="pair-entry-ic"><Icon name="phone" size={22} /></span>
            <span className="b"><b>{tr("Configurer avec mon téléphone")}</b><small>{tr("Scanne un QR code et tape l'adresse et le mot de passe sur ton téléphone plutôt qu'à la télécommande")}</small></span>
            <Icon name="chevron-right" size={20} />
          </button>
        </div>
      )}
      {native && (
        <div className="section" style={{ marginTop: 18 }}>
          <div className="section-head"><h2 className="section-title">{tr("Sur ton Wi-Fi")}</h2></div>
          <div style={{ padding: '4px var(--pad) 6px' }}>
            {found === null && <div className="found-row muted"><div className="spinner sm" /> {tr("Recherche de serveurs Jellyfin, Emby, Plex et Kodi…")}</div>}
            {found?.length === 0 && <div className="found-row muted">{tr("Aucun serveur détecté automatiquement : choisis son type ci-dessous.")}</div>}
            {found?.map((s) => (
              <button key={s.id} className="found-row" onClick={() => open(s.type, s.address, s.name)}>
                <SourceIcon meta={sourceMeta(s.type)} size={36} />
                <span className="b"><b>{s.name}</b><span>{s.address}</span></span>
                <Icon name="chevron-right" size={18} />
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="section" style={{ marginTop: 18 }}>
        <div className="section-head"><h2 className="section-title">{tr("Les plus utilisés")}</h2></div>
        <div className="type-grid" style={{ padding: '4px var(--pad) 10px' }}>
          {POPULAR.map((p) => sourceMeta(p)).map((t) => (
            <button key={t.type} className="type-tile" onClick={() => open(t.type)}>
              <SourceIcon meta={t} size={40} />
              <div className="n">{t.label}</div>
              <div className="d">{t.desc}</div>
            </button>
          ))}
        </div>
      </div>
      {cats.map(([c, label]) => (
        <div key={c} className="section" style={{ marginTop: 18 }}>
          <div className="section-head"><h2 className="section-title">{label}</h2></div>
          <div className="type-grid" style={{ padding: '4px var(--pad) 10px' }}>
            {SOURCE_TYPES.filter((t) => t.category === c && !POPULAR.includes(t.type)).map((t) => (
              <button key={t.type} className="type-tile" onClick={() => navigate(`${routes.settings('add')}?type=${t.type}`)}>
                <SourceIcon meta={t} size={40} />
                <div className="n">{t.label}</div>
                <div className="d">{t.desc}</div>
                {t.nativeOnly && !native && <span className="badge tile-badge">{tr("App Android")}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div style={{ height: 30 }} />
    </div>
  );
}


const DEFAULT_PORTS: Partial<Record<DirectSourceType, number>> = { smb: 445, ftp: 21, sftp: 22 };

function SourceEditor({ type, id, prefill }: { type?: DirectSourceType; id?: string; prefill?: { baseUrl?: string; name?: string } }) {
  const { refresh } = useApp();
  const [src, setSrc] = useState<DirectSource | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showPw, setShowPw] = useState(false);
  // Jellyfin / Emby : la clé API est une méthode de secours, repliée tant qu'elle n'est pas utilisée
  const [apiOpen, setApiOpen] = useState(false);
  const isNew = !id;

  useEffect(() => {
    if (id) {
      getSources().then((l) => setSrc(l.find((x) => x.id === id) ?? null)).catch(() => {});
    } else if (type) {
      const meta = sourceMeta(type);
      setSrc({ id: `${type}-${Date.now().toString(36)}`, type, name: prefill?.name || meta.label, enabled: true, port: DEFAULT_PORTS[type], baseUrl: prefill?.baseUrl });
    }
  }, [id, type]);

  if (!src) return <div className="page"><TopBar back title={tr("Source")} /><div className="center" style={{ padding: 60 }}><div className="spinner" /></div></div>;
  const meta = sourceMeta(src.type);
  const set = (patch: Partial<DirectSource>) => setSrc({ ...src, ...patch });
  const native = Capacitor.isNativePlatform();

  const valueOf = (f: Field): string => {
    if (f === 'urls') return (src.urls ?? []).join('\n');
    if (f === 'userName') return String(src.options?.userName ?? '');
    const v = src[f as keyof DirectSource];
    return v === undefined || v === null ? '' : String(v);
  };
  const setField = (f: Field, v: string) => {
    if (f === 'urls') set({ urls: v.split('\n').map((x) => x.trim()).filter((x, i, a) => x || i === a.length - 1) });
    else if (f === 'userName') set({ options: { ...src.options, userName: v || undefined } });
    else if (f === 'port') set({ port: v ? parseInt(v, 10) || undefined : undefined });
    else set({ [f]: v || undefined } as Partial<DirectSource>);
  };

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const clean: DirectSource = { ...src, baseUrl: src.baseUrl && meta.fields.includes('baseUrl') && SERVER_PORTS[src.type] ? completeServerUrl(src.baseUrl, src.type) : src.baseUrl, urls: src.urls?.map((u) => u.trim()).filter(Boolean), name: src.name.trim() || meta.label };
      if (clean.baseUrl !== src.baseUrl) setSrc(clean);
      let st = await saveSource(clean);
      if (!st.healthy && clean.type === 'sftp' && st.error?.includes(HOST_CHANGED()) && confirm(tr("Ce serveur n'a plus la même identité qu'à la première connexion. C'est normal s'il a été réinstallé ou remplacé ; sinon, quelqu'un se fait peut-être passer pour lui. Lui faire confiance ?"))) {
        await LanFiles.forgetHost({ host: clean.host ?? '', port: clean.port ?? 22 });
        st = await saveSource(clean);
      }
      invalidateLibraries();
      refresh(true);
      if (st.healthy) {
        toast(tr("{0} connectée{1}", [clean.name, st.detail ? ` · ${st.detail}` : '']), 'ok');
        if (isNew) navigate(routes.home(), true);
        else back();
      } else setMsg({ ok: false, text: tr("Enregistrée, mais la connexion a échoué : {0}", [st.error ?? 'erreur inconnue']) });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(tr("Supprimer « {0} » ?", [src.name]))) return;
    await deleteSource(src.id);
    refresh(true);
    toast(tr("Source supprimée"), 'ok');
    back();
  };

  return (
    <div className="page">
      <TopBar back title={isNew ? tr("Ajouter · {0}", [meta.label]) : src.name} />
      <div className="page-head inline" style={{ display: 'flex', gap: 16, alignItems: 'center', paddingLeft: 'var(--pad)', paddingRight: 'var(--pad)' }}>
        <SourceIcon meta={meta} size={56} />
        <div>
          <h1 className="page-title" style={{ fontSize: '1.5rem' }}>{meta.label}</h1>
          <p className="page-sub" style={{ marginTop: 4 }}>{meta.desc}</p>
        </div>
      </div>
      {meta.help && <div className="form-msg" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--text-2)', margin: '0 var(--pad) 14px' }}>{meta.help}</div>}
      {isNew && meta.presets && (
        <div className="chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '0 var(--pad) 14px' }}>
          {meta.presets.map((p) => (
            <button key={p.label} type="button" className="chip" onClick={() => set({ ...p.values, name: p.name })}>{p.label}</button>
          ))}
        </div>
      )}
      {meta.nativeOnly && !native && <div className="form-msg err" style={{ margin: '0 var(--pad) 14px' }}>{tr("Ce type de source nécessite l'application Android (le navigateur ne peut pas ouvrir ces connexions).")}</div>}

      <form
        className="form"
        style={{ padding: '0 var(--pad)' }}
        onSubmit={(e) => { e.preventDefault(); void submit(); }}
        onKeyDown={(e) => {
          // Entrée passe au champ suivant (clavier du téléphone ou de la télé), puis connecte depuis le dernier
          const t = e.target as HTMLElement;
          if (e.key !== 'Enter' || t.tagName !== 'INPUT') return;
          const fields = [...e.currentTarget.querySelectorAll<HTMLInputElement>('input:not([type=hidden])')];
          const i = fields.indexOf(t as HTMLInputElement);
          if (i < 0) return;
          e.preventDefault();
          if (i < fields.length - 1) fields[i + 1].focus();
          else {
            t.blur();
            void submit();
          }
        }}
      >
        <div className="field">
          <label htmlFor="f-name">{tr("Nom")}</label>
          <input id="f-name" value={src.name} onChange={(e) => set({ name: e.target.value })} placeholder={meta.label} />
        </div>
        {meta.fields.map((f) => {
          const apiField = (src.type === 'jellyfin' || src.type === 'emby') && (f === 'token' || f === 'userName');
          if (apiField && !apiOpen && !src.token && !valueOf('userName')) {
            return f === 'token' ? (
              <button key={f} type="button" className="btn btn-soft btn-sm" style={{ marginBottom: 14 }} onClick={() => setApiOpen(true)}>
                <Icon name="key" size={16} /> {tr("Utiliser une clé API à la place")}
              </button>
            ) : null;
          }
          const label = meta.labels?.[f] ?? FIELD_LABELS[f];
          const ph = meta.placeholders?.[f] ?? (f === 'port' && DEFAULT_PORTS[src.type] ? String(DEFAULT_PORTS[src.type]) : '');
          const hint = meta.hints?.[f];
          const secret = f === 'password' || f === 'token';
          return (
            <div key={f} className="field">
              <label htmlFor={`f-${f}`}>{label}</label>
              {f === 'urls' ? (
                <textarea id={`f-${f}`} value={valueOf(f)} placeholder={ph} onChange={(e) => setField(f, e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              ) : secret ? (
                <div className="pw-wrap">
                  <input id={`f-${f}`} type={showPw ? 'text' : 'password'} value={valueOf(f)} placeholder={ph} onChange={(e) => setField(f, e.target.value)} autoComplete="off" />
                  <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? tr("Masquer") : tr("Afficher")}><Icon name={showPw ? 'eye-off' : 'eye'} size={20} /></button>
                </div>
              ) : (
                <input
                  id={`f-${f}`}
                  type={f === 'port' ? 'number' : f === 'baseUrl' || f === 'epgUrl' ? 'url' : 'text'}
                  inputMode={f === 'port' ? 'numeric' : f === 'baseUrl' || f === 'epgUrl' ? 'url' : undefined}
                  value={valueOf(f)}
                  placeholder={ph}
                  onChange={(e) => setField(f, e.target.value)}
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
              )}
              {hint && <div className="hint">{hint}</div>}
              {f === 'baseUrl' && !hint && SERVER_PORTS[src.type] && <div className="hint">{tr("L'adresse IP suffit (ex. 192.168.1.10) : http:// et le port {0} sont ajoutés tout seuls.", [SERVER_PORTS[src.type]!])}</div>}
              {f === 'baseUrl' && (src.type === 'jellyfin' || src.type === 'emby') && native && <ServerFinder emby={src.type === 'emby'} hasUrl={!!src.baseUrl} onPick={(url, name) => set({ baseUrl: url, name: src.name === meta.label ? name : src.name })} />}
              {f === 'baseUrl' && src.type === 'jellyfin' && <QuickConnect src={src} onDone={(patch) => set(patch)} />}
              {f === 'token' && src.type === 'plex' && <PlexLink src={src} onDone={(patch) => set(patch)} />}
            </div>
          );
        })}
        {meta.fields.includes('baseUrl') && meta.category === 'server' && (
          <div className="field">
            <label htmlFor="f-away">{tr("Adresse extérieure (facultatif)")}</label>
            <input
              id="f-away"
              type="url"
              inputMode="url"
              value={typeof src.options?.awayUrl === 'string' ? src.options.awayUrl : ''}
              placeholder="https://media.exemple.fr"
              onChange={(e) => set({ options: { ...src.options, awayUrl: e.target.value.trim() || undefined } })}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
            <div className="hint">{tr("Adresse publique du serveur. À la maison, l'app utilise l'adresse locale (plus rapide) ; dehors, celle-ci.")}</div>
          </div>
        )}
        {native && (meta.category === 'server' || meta.category === 'network') && (
          <div className="field">
            <label htmlFor="f-mac">{tr("Réveil du serveur (Wake-on-LAN)")}</label>
            <input
              id="f-mac"
              value={typeof src.options?.mac === 'string' ? src.options.mac : ''}
              placeholder="AA:BB:CC:DD:EE:FF"
              onChange={(e) => set({ options: { ...src.options, mac: e.target.value.trim() || undefined } })}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
            <div className="hint">{tr("Optionnel : adresse MAC du NAS ou du PC. S'il est en veille, l'app le réveille avant de s'y connecter.")}</div>
            {typeof src.options?.mac === 'string' && src.options.mac && (
              normalizeMac(src.options.mac) ? (
                <button type="button" className="btn btn-soft btn-sm" style={{ marginTop: 8 }} onClick={() => void wakeSource(src, true).then((ok) => toast(ok ? tr("Signal de réveil envoyé") : tr("Envoi impossible (Wi-Fi ?)"), ok ? 'ok' : 'err'))}>
                  <Icon name="wifi" size={16} /> {tr("Réveiller maintenant")}
                </button>
              ) : (
                <div className="hint" style={{ color: 'var(--err)' }}>{tr("Adresse MAC invalide")}</div>
              )
            )}
          </div>
        )}
        {!isNew && src.type === 'jellyfin' && (
          <button type="button" className="btn btn-soft btn-sm" style={{ marginBottom: 14 }} onClick={() => navigate(`/settings/admin?id=${encodeURIComponent(src.id)}`)}>
            <Icon name="shield" size={16} /> {tr("Administration du serveur")}
          </button>
        )}
        {src.type === 'podcast' && (
          <button type="button" className="btn btn-soft btn-sm" style={{ marginBottom: 14 }} onClick={() => navigate('/podcasts')}>
            <Icon name="search" size={16} /> {tr("Chercher un podcast")}
          </button>
        )}
        <button type="button" className="setting" style={{ padding: '6px 0', minHeight: 48 }} onClick={() => set({ enabled: !src.enabled })}>
          <div className="b"><div className="t">{tr("Source activée")}</div></div>
          <span className={`switch ${src.enabled ? 'on' : ''}`} />
        </button>
      </form>

      {msg && <div className={`form-msg ${msg.ok ? 'ok' : 'err'}`} style={{ margin: '4px var(--pad) 10px' }}>{msg.text}</div>}

      <div className="form-actions" style={{ padding: '8px var(--pad) 4px' }}>
        {!isNew && <button className="btn btn-soft" style={{ color: 'var(--err)', flex: '0 0 auto' }} onClick={remove} aria-label={tr("Supprimer")}><Icon name="trash" size={18} /></button>}
        <button className="btn btn-accent" disabled={busy} onClick={() => void submit()}>
          {busy ? <><div className="spinner sm" /> {tr("Connexion…")}</> : <><Icon name="check" size={18} /> {isNew ? tr("Connecter") : tr("Enregistrer")}</>}
        </button>
      </div>
      <div style={{ height: 40 }} />
    </div>
  );
}

function ServerFinder({ emby, hasUrl, onPick }: { emby: boolean; hasUrl: boolean; onPick: (url: string, name: string) => void }) {
  const [list, setList] = useState<{ id: string; name: string; address: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const scan = async () => {
    setBusy(true);
    try {
      const r = await Dlna.discoverJellyfin();
      const l = r.servers.filter((x) => !!x.emby === emby || !emby);
      setList(l);
      if (l.length === 1 && !hasUrl) onPick(l[0].address, l[0].name);
    } catch (e) {
      toast((e as Error).message, 'err');
      setList([]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!hasUrl) void scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (hasUrl && !list && !busy) return null;
  return (
    <div className="server-finder">
      {busy && <div className="hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div className="spinner sm" /> {tr("Recherche de serveurs sur le Wi-Fi…")}</div>}
      {!busy && list && list.length > 0 && (
        <div className="chip-row" style={{ padding: 0, flexWrap: 'wrap' }}>
          {list.map((x) => (
            <button key={x.id} type="button" className="chip" onClick={() => { haptic(); onPick(x.address, x.name); }}>
              <Icon name="server" size={14} /> {x.name} <span style={{ opacity: 0.6 }}>{x.address.replace(/^https?:\/\//, '')}</span>
            </button>
          ))}
        </div>
      )}
      {!busy && list && list.length === 0 && (
        <button type="button" className="hint" style={{ textDecoration: 'underline' }} onClick={() => void scan()}>{tr("Aucun serveur trouvé sur le Wi-Fi · relancer")}</button>
      )}
    </div>
  );
}

function QuickConnect({ src, onDone }: { src: DirectSource; onDone: (patch: Partial<DirectSource>) => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [ctrl, setCtrl] = useState<AbortController | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const linked = !!(src.token && src.options?.userId && !src.username);
  useEffect(() => () => ctrl?.abort(), [ctrl]);

  const start = async () => {
    const c = new AbortController();
    setCtrl(c);
    setErr(null);
    setCode('······');
    try {
      const r = await jellyfinQuickConnect(src.baseUrl ?? '', setCode, c.signal);
      haptic(15);
      onDone({ token: r.token, username: undefined, password: undefined, options: { ...src.options, userId: r.userId, userName: r.userName } });
      toast(tr("Connecté en tant que {0} — appuie sur Connecter", [r.userName]), 'ok');
    } catch (e) {
      if (!c.signal.aborted) setErr((e as Error).message);
    } finally {
      setCode(null);
      setCtrl(null);
    }
  };

  if (code) {
    return (
      <div className="qc-box" ref={(el) => el?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>
        <div className="qc-label">{tr("Code Quick Connect")}</div>
        <div className="qc-code">{code}</div>
        <div className="hint">{tr("Dans Jellyfin (web ou autre appareil connecté) : Profil → Quick Connect → saisis ce code. L'app attend la validation…")}</div>
        <button type="button" className="btn btn-soft btn-sm" onClick={() => ctrl?.abort()}>{tr("Annuler")}</button>
      </div>
    );
  }
  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" className="btn btn-soft btn-sm" onClick={() => void start()} disabled={!src.baseUrl}>
        <Icon name="sparkles" size={16} /> {linked ? tr("Connecté via code{0} · refaire", [src.options?.userName ? ` (${String(src.options.userName)})` : '']) : tr("Se connecter avec un code (Quick Connect)")}
      </button>
      {err && <div className="form-msg err" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}

function PlexLink({ src, onDone }: { src: DirectSource; onDone: (patch: Partial<DirectSource>) => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [ctrl, setCtrl] = useState<AbortController | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => ctrl?.abort(), [ctrl]);
  const start = async () => {
    const c = new AbortController();
    setCtrl(c);
    setErr(null);
    setCode('····');
    try {
      const r = await plexLinkCode(setCode, c.signal);
      haptic(15);
      onDone({ token: r.token, options: { ...src.options, plexUser: r.user } });
      toast(r.user ? tr("Connecté en tant que {0} — appuie sur Connecter", [r.user]) : tr("Compte Plex lié — appuie sur Connecter"), 'ok');
    } catch (e) {
      if (!c.signal.aborted) setErr((e as Error).message);
    } finally {
      setCode(null);
      setCtrl(null);
    }
  };
  if (code) {
    return (
      <div className="qc-box" ref={(el) => el?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>
        <div className="qc-label">{tr("Code Plex")}</div>
        <div className="qc-code">{code}</div>
        <div className="hint">{tr("Sur un appareil connecté à ton compte Plex, ouvre plex.tv/link et saisis ce code. L'app attend la validation…")}</div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => openExternal('https://plex.tv/link')}><Icon name="link" size={16} /> plex.tv/link</button>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => ctrl?.abort()}>{tr("Annuler")}</button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" className="btn btn-soft btn-sm" onClick={() => void start()}>
        <Icon name="sparkles" size={16} /> {src.token ? tr("Compte lié{0} · refaire", [src.options?.plexUser ? ` (${String(src.options.plexUser)})` : '']) : tr("Se connecter avec un code (plex.tv/link)")}
      </button>
      {err && <div className="form-msg err" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}

/* --------------------------------------------------------------- Apparence */

function Appearance() {
  const [wall, setWall] = useState<string | null>(null);
  useEffect(() => { void wallpaperAccent().then(setWall); }, []);
  const s = useSettings();
  return (
    <div className="page">
      <TopBar back title={tr("Apparence")} />
      <div className="page-head"><h1 className="page-title">{tr("Apparence")}</h1></div>
      <div className="settings-group">
        <h3>{tr("Thème")}</h3>
        <div className="segmented" style={{ width: '100%' }}>
          {([['dark', tr("Sombre")], ['oled', 'OLED'], ['light', tr("Clair")], ['auto', tr("Auto")]] as const).map(([v, l]) => (
            <button key={v} className={s.theme === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => setSetting('theme', v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="settings-group">
        <h3>{tr("Couleur d'accent")}</h3>
        <div className="settings-card" style={{ paddingTop: 16 }}>
          <div className="accent-swatches">
            {ACCENTS.map((a) => (
              <button key={a.value} className={`swatch ${s.accent === a.value && !s.accentFromWallpaper ? 'active' : ''}`} style={{ background: a.value }} onClick={() => { haptic(8); setSetting('accentFromWallpaper', false); setSetting('accent', a.value); }} aria-label={a.name} title={a.name} />
            ))}
            {wall && (
              <button className={`swatch wall ${s.accentFromWallpaper ? 'active' : ''}`} style={{ background: wall }} onClick={() => { haptic(8); setSetting('accentFromWallpaper', true); setSetting('accent', wall); }} aria-label={tr("Couleur du fond d'écran")} title={tr("Couleur du fond d'écran")}>
                <Icon name="sparkles" size={16} />
              </button>
            )}
            <label className="swatch" style={{ background: 'conic-gradient(red,yellow,lime,cyan,blue,magenta,red)', cursor: 'pointer', position: 'relative' }} title={tr("Personnalisée")}>
              <input type="color" value={s.accent} onChange={(e) => { setSetting('accentFromWallpaper', false); setSetting('accent', e.target.value); }} style={{ opacity: 0, position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
            </label>
          </div>
        </div>
      </div>
      <Group>
        <Toggle k="posterColors" icon="palette" color="var(--accent-grad)" title={tr("Couleurs de l'affiche")} sub={tr("Les fiches prennent la couleur dominante de l'affiche")} />
        <Row icon="share" title={tr("Partager mon apparence")} sub={tr("Un code à coller dans l'app d'un autre")} onClick={() => void shareText(tr("Mon apparence Media Hub : {0}", [themeCode()]), 'Media Hub').then((r) => r === 'copied' && toast(tr("Copié"), 'ok'))} />
        <Row icon="download" title={tr("Coller une apparence reçue")} onClick={() => {
          const code = window.prompt(tr("Colle ici le message ou le code reçu"));
          if (!code) return;
          const ok = applyThemeCode(code);
          toast(ok ? tr("Apparence appliquée") : tr("Ce code n'est pas valable"), ok ? 'ok' : 'err');
        }} />
      </Group>
      <div className="settings-group">
        <h3>{tr("Taille des affiches")}</h3>
        <div className="segmented" style={{ width: '100%' }}>
          {([['sm', tr("Petite")], ['md', tr("Moyenne")], ['lg', tr("Grande")]] as const).map(([v, l]) => (
            <button key={v} className={s.cardSize === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => setSetting('cardSize', v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="settings-group">
        <h3>{tr("Langue")}</h3>
        <select className="input" aria-label={tr("Langue")} value={s.language ?? 'auto'} onChange={(e) => { setSetting('language', e.target.value as Settings['language']); setTimeout(() => location.reload(), 150); }}>
          {LANGUAGES.map(([v, l]) => (
            <option key={v} value={v}>{v === 'auto' ? tr("Langue du téléphone") : l}</option>
          ))}
        </select>
      </div>
      <div className="settings-group">
        <h3>{tr("Page au démarrage")}</h3>
        <select className="input" aria-label={tr("Page au démarrage")} value={s.startPage} onChange={(e) => setSetting('startPage', e.target.value as Settings['startPage'])}>
          {([['home', tr("Accueil")], ['libraries', tr("Explorer")], ['mylist', tr("Ma liste")], ['live', tr("TV en direct")], ['downloads', tr("Téléchargements")], ['requests', tr("Demandes (Jellyseerr)")]] as const).map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
      </div>
      <Group title={tr("Accueil")}>
        <Row icon="sliders" color="linear-gradient(135deg,#7c5cff,#c86dd7)" title={tr("Personnaliser l'accueil")} sub={tr("Masquer, afficher et réordonner les rangées")} onClick={() => navigate('/?edit=1')} />
        {!document.documentElement.classList.contains('tv') && Math.max(screen.width, screen.height) >= 840 && <Toggle k="twoPanes" icon="library" color="linear-gradient(135deg,#7c5cff,#2fb5ff)" title={tr("Deux colonnes sur grand écran")} sub={tr("Tablette ou téléphone pliant : la fiche s'ouvre à droite de la liste")} />}
        <Toggle k="heroAutoplay" icon="sparkles" color="var(--accent-grad)" title={tr("Défilement automatique de la bannière")} />
        <Toggle k="heroTrailer" icon="film" color="linear-gradient(135deg,#e52d27,#b31217)" title={tr("Bande-annonce dans la bannière")} sub={tr("Lit sans le son la bande-annonce du serveur quand elle existe (en Wi-Fi seulement)")} />
        {document.documentElement.classList.contains('tv') && (
          <Select k="screensaverMin" icon="image" color="linear-gradient(135deg,#0f2027,#2c5364)" title={tr("Économiseur d'écran")} sub={tr("Les images de tes bibliothèques défilent avec l'heure quand la TV reste inactive")} options={[[0, tr("Jamais")], [5, tr("Après 5 min")], [10, tr("Après 10 min")], [20, tr("Après 20 min")], [30, tr("Après 30 min")]]} />
        )}
        {document.documentElement.classList.contains('tv') && s.screensaverMin > 0 && <Select k="saverShows" icon="image" color="linear-gradient(135deg,#fa2921,#ffb400)" title={tr("Images de l'économiseur")} sub={tr("Les photos viennent d'Immich ou de Nextcloud (WebDAV)")} options={[['library', tr("Films et séries")], ['photos', tr("Photos de famille")], ['both', tr("Les deux")]]} />}
        {document.documentElement.classList.contains('tv') && s.screensaverMin > 0 && <WeatherCity />}
        <Toggle k="homeByTime" icon="clock" color="linear-gradient(135deg,#fbc531,#e84393)" title={tr("Accueil selon l'heure")} sub={tr("Podcasts et musique d'abord le matin, films, séries et télé le soir")} />
        <Toggle k="homeShowLibraries" icon="library" color="linear-gradient(135deg,#3a7bd5,#00d2ff)" title={tr("Afficher mes bibliothèques")} />
        <Toggle k="groupDuplicates" icon="layers" title={tr("Une seule affiche par titre")} sub={tr("Un film présent sur deux serveurs ou en deux qualités n'apparaît qu'une fois ; la version se choisit sur la fiche")} />
        <Toggle k="showRatings" icon="star" color="linear-gradient(135deg,#f5a524,#ff6b5b)" title={tr("Afficher les notes")} />
        <Toggle k="blurSpoilers" icon="eye-off" color="linear-gradient(135deg,#434343,#1f1f1f)" title={tr("Flouter les épisodes non vus")} sub={tr("Image et résumé cachés tant que l'épisode n'est pas vu")} />
      </Group>
      <Group title={tr("Confort")}>
        <Toggle k="reduceMotion" icon="zap" title={tr("Réduire les animations")} />
        <Select k="glass" icon="layers" title={tr("Effets de transparence")} sub={tr("Les désactiver rend l'app plus fluide sur les appareils modestes")} options={[['auto', tr("Automatique")], ['on', tr("Activés")], ['off', tr("Désactivés")]]} />
        <Select k="textSize" icon="type" title={tr("Taille du texte")} options={[['normal', tr("Normale")], ['large', tr("Grande")], ['xlarge', tr("Très grande")]]} />
        <Toggle k="highContrast" icon="eye" title={tr("Contraste renforcé")} sub={tr("Textes plus blancs, bordures visibles, sans effets de transparence")} />
        <Toggle k="haptics" icon="phone" title={tr("Retour haptique")} sub={tr("Légères vibrations au toucher")} />
      </Group>
      <div style={{ height: 40 }} />
    </div>
  );
}

/* ------------------------------------------------------------------ Lecture */

const LANGS: [string, string][] = [['fr', tr("Français")], ['en', tr("Anglais")], ['es', tr("Espagnol")], ['de', tr("Allemand")], ['it', tr("Italien")], ['pt', tr("Portugais")], ['ja', tr("Japonais")], ['ko', tr("Coréen")], ['zh', tr("Chinois")]];

function Playback() {
  const s = useSettings();
  return (
    <div className="page">
      <TopBar back title={tr("Lecture")} />
      <div className="page-head"><h1 className="page-title">{tr("Lecture")}</h1></div>
      <JumpBar />
      <Group title={tr("Qualité")}>
        <Select
          k="maxBitrate"
          icon="layers"
          color="linear-gradient(135deg,#7c5cff,#5b7cff)"
          title={tr("Débit maximal")}
          sub={tr("Au-delà, Jellyfin/Plex transcodent. Utile en 4G.")}
          options={[[0, 'Original'], [40_000_000, '40 Mb/s · 4K'], [20_000_000, '20 Mb/s · 1080p'], [8_000_000, '8 Mb/s · 1080p'], [4_000_000, '4 Mb/s · 720p'], [2_000_000, '2 Mb/s · 480p'], [1_000_000, '1 Mb/s']]}
        />
        {Capacitor.isNativePlatform() && (
          <>
            <VideoPlayerChoice />
            <Select k="mobileMaxBitrate" icon="wifi" color="linear-gradient(135deg,#11998e,#38ef7d)" title={tr("Mode voyage : qualité en données mobiles")} sub={tr("Hors Wi-Fi, les vidéos des serveurs sont converties à ce débit. {0}", [mobileUsage()])} options={[[0, tr("Pas de limite")], [8_000_000, '1080p · 8 Mb/s'], [4_000_000, '720p · 4 Mb/s'], [1_500_000, '480p · 1,5 Mb/s'], [720_000, '360p · 720 kb/s']]} />
            {s.videoPlayer !== 'external' && <Toggle k="autoPip" icon="pip" title={tr("Image dans l'image automatique")} sub={tr("En quittant l'app pendant un film, la vidéo continue dans une petite fenêtre")} />}
            {s.videoPlayer !== 'external' && <Toggle k="backgroundPlay" icon="headphones" title={tr("Lecture en arrière-plan")} sub={tr("Le son continue écran éteint ou dans une autre app, avec les commandes dans la notification")} />}
            <Select k="liveRewind" icon="rotate-ccw" title={tr("Revenir en arrière sur la TV en direct")} sub={tr("La pause marche toujours. Pour remonter avant la pause, l'app garde en permanence les dernières minutes sur l'appareil.")} options={[[0, tr("Pause seulement")], [30, '30 min'], [60, tr("1 heure")], [120, tr("2 heures")]]} />
            {s.videoPlayer !== 'external' && <Toggle k="matchFrameRate" icon="tv" title={tr("Fréquence de l'écran adaptée (Android TV)")} sub={tr("Bascule la TV en 24p, 25p… selon le film")} />}
            {s.videoPlayer !== 'external' && document.documentElement.classList.contains('tv') && <Toggle k="audioPassthrough" icon="volume" title={tr("Son Dolby / DTS d'origine")} sub={tr("Envoyé tel quel à la TV ou à l'ampli. À désactiver si certaines vidéos ou chaînes sont muettes.")} />}
          </>
        )}
        <Toggle k="preferTranscode" icon="zap" color="linear-gradient(135deg,#f5a524,#ff6b5b)" title={tr("Toujours transcoder")} sub={tr("À activer si certains fichiers ne se lisent pas")} />
        <Select k="resumeMode" icon="history" title={tr("Reprise de lecture")} options={[['auto', tr("Reprendre automatiquement")], ['never', tr("Toujours depuis le début")]]} />
        <Toggle k="keepScreenOn" icon="sun" title={tr("Garder l'écran allumé")} />
      </Group>
      <Group title={tr("Enchaînement")}>
        <Select k="cinemaTrailers" icon="film" color="linear-gradient(135deg,#e52d27,#b31217)" title={tr("Mode cinéma")} sub={tr("Des bandes-annonces de films pas encore vus, présentes sur ton serveur, avant chaque film")} options={[[0, tr("Désactivé")], [1, tr("1 bande-annonce")], [2, tr("{0} bandes-annonces", [2])], [3, tr("{0} bandes-annonces", [3])]]} />
        <Toggle k="autoplayNext" icon="skip-fwd" color="linear-gradient(135deg,#1fbf8f,#11998e)" title={tr("Épisode suivant automatique")} />
        <Select k="autoplayCountdown" icon="timer" title={tr("Compte à rebours")} options={[[5, '5 s'], [10, '10 s'], [15, '15 s'], [20, '20 s'], [30, '30 s']]} />
        <Select k="stillWatching" icon="eye" title={tr("Tu regardes toujours ?")} sub={tr("Mise en pause après plusieurs épisodes enchaînés sans toucher l'écran")} options={[[0, tr("Jamais")], [2, tr("Après {0} épisodes", [2])], [3, tr("Après {0} épisodes", [3])], [5, tr("Après {0} épisodes", [5])]]} />
        <Select k="skipIntro" icon="skip-intro" title={tr("Génériques d'ouverture")} sub={tr("D'après le serveur s'il les a repérés, sinon à l'oreille. Chaque série peut avoir son propre choix : lecteur → Réglages → Pour cette série.")} options={[['button', tr("Bouton « Passer »")], ['auto', tr("Passer automatiquement")], ['off', tr("Ne rien faire")]]} />
        <Toggle k="learnIntros" icon="mic" title={tr("Reconnaître les génériques à l'oreille")} sub={tr("Au troisième épisode d'une série, son générique est reconnu tout seul, même si le serveur ne le connaît pas. Rien ne sort de l'appareil.")} />
        <Select k="skipAds" icon="skip-fwd" title={tr("Publicités des enregistrements TV")} sub={tr("Repérées par le serveur (Jellyfin avec une extension de détection, Plex DVR) ou, pour les enregistrements de cet appareil, d'après le son")} options={[['auto', tr("Passer automatiquement")], ['button', tr("Bouton « Passer »")], ['off', tr("Ne rien faire")]]} />
        <Toggle k="recapPrevious" icon="history" title={tr("Précédemment")} sub={tr("Après quelques jours sans regarder une série, le résumé de l'épisode précédent s'affiche au lancement du suivant")} />
        <Select k="seekStep" icon="forward" title={tr("Saut avant / arrière")} options={[[5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']]} />
        <Select k="defaultSpeed" icon="gauge" title={tr("Vitesse par défaut")} options={[[0.75, '0,75×'], [1, tr("Normale")], [1.25, '1,25×'], [1.5, '1,5×'], [2, '2×']]} />
      </Group>
      <Group title={tr("Langues")}>
        <Select k="audioLang" icon="music" title={tr("Langue audio préférée")} options={LANGS} />
        <Select k="subLang" icon="cc" title={tr("Langue des sous-titres")} options={LANGS} />
        <Toggle k="preferAudioDescription" icon="eye" title={tr("Audiodescription")} sub={tr("Choisir automatiquement la piste d'audiodescription quand le film ou l'épisode en a une")} />
      </Group>
      {Capacitor.isNativePlatform() && (
        <Group title={tr("Son des films")}>
          <Toggle k="nightMode" icon="moon" title={tr("Mode nuit")} sub={tr("Réduit l'écart entre les explosions et les dialogues, pour regarder sans réveiller toute la maison")} />
          <Toggle k="dialogBoost" icon="mic" title={tr("Voix plus claires")} sub={tr("Renforce les fréquences de la voix et atténue les basses")} />
        </Group>
      )}
      <SubPreview />
      <OpenSubtitlesBlock />
      {!document.documentElement.classList.contains('tv') && (
        <Group title={tr("Gestes du lecteur")}>
          <Select k="gestureLeft" icon="sun" title={tr("Glisser à gauche, de haut en bas")} options={[['br', tr("Luminosité")], ['vol', tr("Volume")], ['none', tr("Rien")]]} />
          <Select k="gestureRight" icon="volume" title={tr("Glisser à droite, de haut en bas")} options={[['vol', tr("Volume")], ['br', tr("Luminosité")], ['none', tr("Rien")]]} />
          <Toggle k="gestureSwipe" icon="forward" title={tr("Glisser sur le côté pour avancer ou reculer")} />
          <Select k="gestureHold" icon="gauge" title={tr("Garder le doigt appuyé")} options={[[2, tr("Vitesse ×{0}", [2])], [1.5, tr("Vitesse ×{0}", ['1,5'])], [3, tr("Vitesse ×{0}", [3])], [0, tr("Rien")]]} />
          <Select k="gestureCenter" icon="maximize" title={tr("Toucher deux fois au milieu")} options={[['fs', tr("Plein écran")], ['pause', tr("Lecture / pause")], ['zoom', tr("Remplir l'écran")], ['none', tr("Rien")]]} />
        </Group>
      )}
      <div style={{ height: 40 }} />
    </div>
  );
}

function MusicSettings() {
  const s = useSettings();
  const [eq, setEq] = useState(false);
  return (
    <div className="page">
      <TopBar back title={tr("Musique")} />
      <div className="page-head"><h1 className="page-title">{tr("Musique")}</h1></div>
      <Group>
        <Row icon="sliders" color="linear-gradient(135deg,#f7971e,#ffd200)" title={tr("Égaliseur")} sub={s.eqEnabled ? tr("Activé · {0}", [s.eqPreset === 'custom' ? tr("Personnalisé") : EQ_PRESETS.find((p) => p.id === s.eqPreset)?.label() ?? '']) : tr("Désactivé")} onClick={() => setEq(true)} />
        <Select k="crossfade" icon="shuffle" color="linear-gradient(135deg,#ff6a88,#ff99ac)" title={tr("Fondu enchaîné")} sub={tr("La fin d'un titre se fond dans le début du suivant")} options={[[0, tr("Désactivé")], [2, '2 s'], [4, '4 s'], [6, '6 s'], [8, '8 s'], [12, '12 s']]} />
        {Capacitor.isNativePlatform() && <Toggle k="resumeOnHeadset" icon="headphones" color="linear-gradient(135deg,#2193b0,#6dd5ed)" title={tr("Reprendre au branchement du casque")} sub={tr("La musique coupée il y a moins d'une heure repart quand le casque Bluetooth ou la voiture se reconnecte")} />}
        {Capacitor.isNativePlatform() && <Toggle k="eqPerDevice" icon="sliders" color="linear-gradient(135deg,#f7971e,#ffd200)" title={tr("Égaliseur par appareil")} sub={tr("Chaque casque ou enceinte garde son propre réglage d'égaliseur")} />}
        {Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Music') && !document.documentElement.classList.contains('tv') && <Toggle k="carLibrary" icon="music" color="linear-gradient(135deg,#1fbf8f,#0f7f6a)" title={tr("Android Auto")} sub={tr("Playlists, albums récents, podcasts, radios et téléchargements dans la voiture, sans ouvrir l'app. App installée hors du Play Store : dans Android Auto, active d'abord « Sources inconnues » dans les paramètres pour les développeurs.")} />}
        <Toggle k="normalizeVolume" icon="volume" color="linear-gradient(135deg,#43cea2,#185a9d)" title={tr("Volume égal entre les titres")} sub={tr("Baisse les morceaux trop forts grâce à l'analyse du serveur (Jellyfin 10.9 et plus)")} />
        <Toggle k="onlineLyrics" icon="mic" title={tr("Paroles depuis LRCLIB")} sub={tr("Quand le serveur n'a pas les paroles, elles sont cherchées sur lrclib.net (seuls l'artiste et le titre sont envoyés)")} />
      </Group>
      {eq && <EqualizerSheet onClose={() => setEq(false)} />}
      <div style={{ height: 40 }} />
    </div>
  );
}

function DownloadSettings() {
  return (
    <div className="page">
      <TopBar back title={tr("Téléchargements")} />
      <div className="page-head"><h1 className="page-title">{tr("Téléchargements")}</h1></div>
      <Group>
        <Toggle k="downloadWifiOnly" icon="download" title={tr("Télécharger uniquement en Wi-Fi")} sub={tr("Les téléchargements attendent le Wi-Fi pour ne pas consommer tes données mobiles")} />
        <Select k="downloadQuality" icon="layers" title={tr("Qualité des téléchargements")} sub={tr("Une qualité réduite prend bien moins de place (convertie par Jellyfin, Emby ou Plex). Les sous-titres sont gardés hors ligne.")} options={[[0, tr("Original")], [8_000_000, '1080p · 8 Mb/s'], [4_000_000, '720p · 4 Mb/s'], [2_000_000, '480p · 2 Mb/s'], [1_000_000, '360p · 1 Mb/s']]} />
        <StorageSelect />
        <Select k="autoDeleteWatched" icon="trash" title={tr("Supprimer les vidéos vues")} sub={tr("Films et épisodes téléchargés effacés automatiquement après les avoir regardés")} options={[[0, tr("Jamais")], [1, tr("Après 1 jour")], [7, tr("Après {0} jours", [7])], [14, tr("Après {0} jours", [14])], [30, tr("Après {0} jours", [30])]]} />
      </Group>
      <div style={{ height: 40 }} />
    </div>
  );
}

function NotificationSettings() {
  const s = useSettings();
  return (
    <div className="page">
      <TopBar back title={tr("Notifications")} />
      <div className="page-head"><h1 className="page-title">{tr("Notifications")}</h1></div>
      <Group>
        <Toggle k="newEpisodeAlerts" icon="bell" title={tr("Nouveaux épisodes")} sub={tr("Préviens-moi quand un nouvel épisode d'une série que je regarde arrive sur mes serveurs (vérifié à l'ouverture de l'app puis toutes les 3 heures)")} />
        <Toggle k="weeklyDigest" icon="bell" title={tr("Résumé de la semaine")} sub={tr("Chaque dimanche soir : ce qui est arrivé sur tes serveurs et les épisodes à venir")} />
        <Toggle k="serverAlerts" icon="server" title={tr("Serveur en panne ou disque presque plein")} sub={tr("Vérifié toutes les dix minutes quand l'app est ouverte")} />
        {(s.newEpisodeAlerts || s.serverAlerts) && <QuietHours />}
      </Group>
      <div style={{ height: 40 }} />
    </div>
  );
}

/** Raccourcis vers les groupes d'une longue page de réglages */
function JumpBar() {
  const bar = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState<string[]>([]);
  const heads = () => Array.from(bar.current?.parentElement?.querySelectorAll<HTMLElement>('.settings-group > h3') ?? []);
  useEffect(() => setNames(heads().map((h) => h.textContent ?? '')), []);
  const go = (i: number) => {
    const g = heads()[i]?.parentElement;
    if (!g) return;
    g.scrollIntoView({ block: 'start', behavior: document.documentElement.classList.contains('reduce-motion') || document.documentElement.classList.contains('tv') ? 'auto' : 'smooth' });
    // Télécommande : la suite des flèches part du groupe choisi
    if (document.body.classList.contains('tv-nav')) g.querySelector<HTMLElement>('button, select, input')?.focus({ preventScroll: true });
  };
  return <div ref={bar} className="chip-row jump">{names.map((n, i) => <button key={n} className="chip" onClick={() => go(i)}>{n}</button>)}</div>;
}


function OpenSubtitlesBlock() {
  const s = useSettings();
  const [key, setKey] = useState(s.osApiKey);
  const [user, setUser] = useState(s.osUser);
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await osSaveAccount(key, user, pass) });
      setPass('');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group title="OpenSubtitles">
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Cherche des sous-titres sur OpenSubtitles.com quand ton serveur n'en a pas (lecteur → Sous-titres → Chercher sur OpenSubtitles). Crée une clé d'API gratuite : opensubtitles.com → ton profil → API consumers. Le compte est facultatif mais donne plus de téléchargements par jour.")}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="field">
            <label htmlFor="f-oskey">{tr("Clé d'API")}</label>
            <input id="f-oskey" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          </div>
          <div className="field">
            <label htmlFor="f-osuser">{tr("Identifiant (facultatif)")}</label>
            <input id="f-osuser" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          </div>
          <div className="field">
            <label htmlFor="f-ospass">{tr("Mot de passe")}</label>
            <input id="f-ospass" type="password" value={pass} placeholder={s.osPass ? '••••••••' : ''} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-accent" type="submit" disabled={busy || !key.trim()}>{busy ? <div className="spinner sm" /> : <Icon name="check" size={16} />} {tr("Enregistrer et tester")}</button>
            <button className="btn btn-soft" type="button" onClick={() => openExternal('https://www.opensubtitles.com/consumers')}><Icon name="link" size={16} /> opensubtitles.com</button>
          </div>
          {msg && <div className={`form-msg ${msg.ok ? 'ok' : 'err'}`} style={{ marginTop: 8 }}>{msg.text}</div>}
        </form>
      </div>
    </Group>
  );
}

function SubPreview() {
  const s = useSettings();
  return (
    <div className="settings-group">
      <h3>{tr("Sous-titres")}</h3>
      <div className="settings-card">
        <div style={{ height: 150, background: 'linear-gradient(135deg,#1d2b4a,#4a2a3d)', position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: `${s.subBottom}%` }}>
          <span style={{ background: `rgba(0,0,0,${s.subBg})`, color: s.subColor, fontWeight: s.subBold ? 800 : 600, fontSize: `${(s.subSize / 100) * 1.1}rem`, padding: '2px 8px', borderRadius: 4, textShadow: '0 1px 3px rgba(0,0,0,.9)' }}>
            {tr("Voici un aperçu des sous-titres.")}
          </span>
        </div>
        <div className="form" style={{ paddingTop: 14 }}>
          <div className="field"><label>{tr("Taille ·")} {s.subSize} %</label><input type="range" aria-label={tr("Taille ·").replace(/ ·$/, "")} min={60} max={200} step={10} value={s.subSize} onChange={(e) => setSetting('subSize', +e.target.value)} /></div>
          <div className="field"><label>{tr("Fond ·")} {Math.round(s.subBg * 100)} %</label><input type="range" aria-label={tr("Fond ·").replace(/ ·$/, "")} min={0} max={1} step={0.05} value={s.subBg} onChange={(e) => setSetting('subBg', +e.target.value)} /></div>
          <div className="field"><label>{tr("Hauteur ·")} {s.subBottom} %</label><input type="range" aria-label={tr("Hauteur ·").replace(/ ·$/, "")} min={2} max={40} step={1} value={s.subBottom} onChange={(e) => setSetting('subBottom', +e.target.value)} /></div>
          <div className="field">
            <label>{tr("Couleur")}</label>
            <div style={{ display: 'flex', gap: 10 }}>
              {['#ffffff', '#ffe14d', '#7df9ff', '#b6ff8a', '#ffb0d0'].map((c) => (
                <button key={c} className={`swatch ${s.subColor === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setSetting('subColor', c)} aria-label={c} />
              ))}
            </div>
          </div>
        </div>
        <Toggle k="subBold" title={tr("Texte gras")} />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Mises à jour */

function UpdatesGroup() {
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<UpdateInfo | null>(null);
  const prefs = useStore(updatePrefs);
  const check = async () => {
    setBusy(true);
    try {
      const u = await checkForUpdate(true);
      if (u) setFound(u);
      else toast(tr("Media Hub est à jour (version {0})", [APP_VERSION]), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group title={tr("Mises à jour")}>
      <Row icon="refresh" color="linear-gradient(135deg,#7c5cff,#5b7cff)" title={tr("Rechercher une mise à jour")} sub={prefs.lastCheck ? tr("Dernière vérification : {0}", [new Date(prefs.lastCheck).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })]) : undefined} value={busy ? '…' : undefined} onClick={() => void check()} />
      <Toggle k="autoUpdateCheck" icon="bell" title={tr("Vérifier automatiquement")} sub={tr("Une fois par jour, depuis les versions publiées sur GitHub")} />
      <Toggle k="betaUpdates" icon="sparkles" title={tr("Versions bêta")} sub={tr("Recevoir aussi les versions de test, plus tôt")} />
      {found && <UpdateSheet info={found} onClose={() => setFound(null)} />}
    </Group>
  );
}

/* ---------------------------------------------------------------- Données */

function DataSection() {
  const [withSources, setWithSources] = useState(false);
  const { refresh } = useApp();

  const [encrypt, setEncrypt] = useState(true);
  const askPassword = (msg: string) => window.prompt(msg)?.trim() || '';

  const doExport = async () => {
    let password = '';
    if (encrypt) {
      password = askPassword(tr("Mot de passe de la sauvegarde (il sera demandé pour la restaurer)"));
      if (!password) return;
    }
    const data = await buildBackup(withSources);
    const text = password ? await encryptBackup(JSON.stringify(data), password) : JSON.stringify(data, null, 2);
    const ext = password ? 'umhb' : 'json';
    const mime = password ? 'application/octet-stream' : 'application/json';
    const name = `mediahub-sauvegarde-${new Date().toISOString().slice(0, 10)}-${new Date().toTimeString().slice(0, 5).replace(':', 'h')}.${ext}`;
    if (Capacitor.isNativePlatform()) {
      // La WebView Android ignore les liens de téléchargement : écriture native dans Téléchargements/MediaHub
      try {
        const r = await Downloads.saveFile({ name, text, mime });
        const share = { label: tr("Partager"), run: () => void Downloads.shareFile({ uri: r.uri, mime, title: name }).catch((e: Error) => toast(e.message, 'err')) };
        if (r.public) toast(tr("Sauvegarde enregistrée dans Téléchargements › MediaHub"), 'ok', share, 6000);
        else void share.run();
      } catch (e) {
        toast((e as Error).message, 'err');
      }
      return;
    }
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(tr("Sauvegarde exportée"), 'ok');
  };

  const doImport = async (f: File) => {
    try {
      let data = JSON.parse(await f.text()) as Record<string, unknown>;
      if (isEncrypted(data)) {
        const password = askPassword(tr("Mot de passe de la sauvegarde"));
        if (!password) return;
        data = await decryptBackup(data, password);
      }
      await applyBackup(data);
      toast(tr("Sauvegarde restaurée, redémarrage…"), 'ok');
      window.setTimeout(() => location.reload(), 900);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  const purge = () => {
    if (!confirm(tr("Effacer l'historique de lecture local ?"))) return;
    clearHistory();
    toast(tr("Historique effacé"), 'ok');
  };

  const clearCache = () => {
    invalidateLibraries();
    refresh(true);
    toast(tr("Cache vidé"), 'ok');
  };

  const reset = async () => {
    if (!confirm(tr("Tout réinitialiser ? Les sources, réglages et l'historique de cet appareil seront supprimés."))) return;
    await saveSources([]);
    for (const k of BACKUP_KEYS) localStorage.removeItem(pkey(k));
    location.reload();
  };

  return (
    <div className="page">
      <TopBar back title={tr("Données")} />
      <div className="page-head"><h1 className="page-title">{tr("Sauvegarde et données")}</h1></div>
      <Group title={tr("Sauvegarde")}>
        <Toggle_ on={encrypt} set={setEncrypt} title={tr("Chiffrer avec un mot de passe")} sub={tr("Recommandé : sans le mot de passe, le fichier est illisible")} />
        <Toggle_ on={withSources} set={setWithSources} title={tr("Inclure les sources")} sub={encrypt ? tr("Serveurs et identifiants, protégés par le mot de passe") : tr("Attention : le fichier contiendra tes mots de passe en clair.")} />
        <Row icon="download" color="linear-gradient(135deg,#1fbf8f,#11998e)" title={tr("Exporter une sauvegarde")} sub={tr("Réglages, historique, Ma liste")} onClick={() => void doExport()} />
        <label className="setting" style={{ cursor: 'pointer' }} tabIndex={0} role="button" onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.querySelector('input')?.click(); } }}>
          <div className="ico" style={{ background: 'linear-gradient(135deg,#3a7bd5,#00d2ff)' }}><Icon name="upload" size={19} /></div>
          <div className="b"><div className="t">{tr("Restaurer une sauvegarde")}</div><div className="s">{tr("Fichier .umhb ou .json exporté depuis Media Hub")}</div></div>
          <input type="file" accept="application/json,.json,.umhb,application/octet-stream" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); }} />
        </label>
      </Group>
      <WebdavBlock />
      <Group title={tr("Historique")}>
        <Row icon="history" color="linear-gradient(135deg,#3a7bd5,#00d2ff)" title={tr("Copier l'historique")} sub={tr("D'un serveur à un autre, ou avec Trakt : films et épisodes déjà vus")} onClick={() => navigate(routes.settings('watched'))} />
      </Group>
      <Group title={tr("Nettoyage")}>
        <Row icon="refresh" title={tr("Vider le cache des bibliothèques")} onClick={clearCache} />
        <Row icon="history" title={tr("Effacer l'historique local")} onClick={purge} />
        <Row icon="trash" color="var(--err)" title={tr("Tout réinitialiser")} sub={tr("Supprime sources, réglages et historique de cet appareil")} onClick={() => void reset()} />
      </Group>
      <div style={{ height: 40 }} />
    </div>
  );
}

/** Sauvegarde chiffrée sur un dossier WebDAV (Nextcloud, NAS…), à la main ou chaque semaine */
function WebdavBlock() {
  const cfg = useStore(backupStore);
  const [url, setUrl] = useState(cfg.url);
  const [user, setUser] = useState(cfg.user);
  const [pass, setPass] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'up' | 'down' | 'sync'>('');
  const save = async () => {
    setBusy('save');
    try {
      if (!url.trim()) throw new Error(tr("Indique l'adresse du dossier WebDAV"));
      if (!/^https?:\/\//.test(url.trim())) throw new Error(tr("L'adresse doit commencer par http:// ou https://"));
      if (!secret && !cfg.secret) throw new Error(tr("Choisis un mot de passe de chiffrement"));
      await saveBackupConfig({ url: url.trim(), user: user.trim(), ...(pass ? { plainPass: pass } : {}), ...(secret ? { plainSecret: secret } : {}) });
      setPass('');
      setSecret('');
      toast(tr("Dossier WebDAV enregistré"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy('');
    }
  };
  const up = async () => {
    setBusy('up');
    try {
      await uploadBackup();
      toast(tr("Sauvegarde envoyée"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy('');
    }
  };
  const down = async () => {
    if (!confirm(tr("Remplacer les réglages, l'historique et Ma liste de ce profil par la sauvegarde du dossier WebDAV ?"))) return;
    setBusy('down');
    try {
      await restoreFromWebdav();
      toast(tr("Sauvegarde restaurée, redémarrage…"), 'ok');
      window.setTimeout(() => location.reload(), 900);
    } catch (e) {
      toast((e as Error).message, 'err');
      setBusy('');
    }
  };
  const sync = async () => {
    setBusy('sync');
    try {
      const { changed } = await cloudSync();
      toast(changed ? tr("{0} changement(s) repris de tes autres appareils", [changed]) : tr("Tout est à jour"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy('');
    }
  };
  const ready = !!cfg.url && !!cfg.secret;
  return (
    <Group title={tr("Sauvegarde WebDAV (Nextcloud, NAS…)")}>
      <div className="setting" style={{ display: 'block' }}>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="field">
            <label htmlFor="f-dav-url">{tr("Adresse du dossier")}</label>
            <input id="f-dav-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://cloud.exemple.fr/remote.php/dav/files/moi/MediaHub" autoComplete="off" autoCapitalize="off" inputMode="url" />
            <div className="hint">{tr("Le fichier {0} y est remplacé à chaque sauvegarde.", [REMOTE_NAME])}</div>
          </div>
          <div className="field">
            <label htmlFor="f-dav-user">{tr("Utilisateur")}</label>
            <input id="f-dav-user" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" autoCapitalize="off" />
          </div>
          <div className="field">
            <label htmlFor="f-dav-pass">{tr("Mot de passe WebDAV")}</label>
            <input id="f-dav-pass" type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={cfg.pass ? tr("Enregistré (laisser vide pour le garder)") : tr("Mot de passe d'application conseillé")} autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="f-dav-secret">{tr("Mot de passe de chiffrement")}</label>
            <input id="f-dav-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={cfg.secret ? tr("Enregistré (laisser vide pour le garder)") : tr("Retiens-le : il sera demandé pour restaurer")} autoComplete="off" />
          </div>
          <button className="btn btn-accent" type="submit" disabled={!!busy}>{busy === 'save' ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Enregistrer")}</button>
        </form>
      </div>
      {ready && (
        <>
          <Toggle_ on={!!cfg.sync} set={(v) => { backupStore.set((c) => ({ ...c, sync: v })); if (v) void sync(); }} title={tr("Garder mes appareils à jour")} sub={tr("Historique, Ma liste, notes et livres en cours, chiffrés dans ce dossier. À activer sur chaque appareil, avec le même dossier et le même mot de passe de chiffrement.")} />
          {cfg.sync && <Row icon="refresh" color="linear-gradient(135deg,#8e2de2,#4a00e0)" title={tr("Synchroniser maintenant")} sub={cfg.syncError ? `⚠ ${cfg.syncError}` : cfg.syncAt ? tr("Dernière synchronisation : {0}", [new Date(cfg.syncAt).toLocaleString(locale)]) : undefined} value={busy === 'sync' ? <div className="spinner sm" /> : undefined} onClick={() => void sync()} />}
          <Toggle_ on={cfg.auto} set={(v) => backupStore.set((c) => ({ ...c, auto: v }))} title={tr("Sauvegarde automatique chaque semaine")} sub={tr("Au lancement de l'app, si la dernière a plus de 7 jours")} />
          <Toggle_ on={cfg.withSources} set={(v) => backupStore.set((c) => ({ ...c, withSources: v }))} title={tr("Inclure les sources")} sub={tr("Serveurs et identifiants, protégés par le mot de passe")} />
          <Row icon="upload" color="linear-gradient(135deg,#1fbf8f,#11998e)" title={tr("Sauvegarder maintenant")} sub={cfg.lastError ? `⚠ ${cfg.lastError}` : cfg.lastAt ? tr("Dernière sauvegarde : {0}", [new Date(cfg.lastAt).toLocaleString(locale)]) : tr("Jamais sauvegardé")} value={busy === 'up' ? <div className="spinner sm" /> : undefined} onClick={() => void up()} />
          <Row icon="download" color="linear-gradient(135deg,#3a7bd5,#00d2ff)" title={tr("Restaurer depuis WebDAV")} value={busy === 'down' ? <div className="spinner sm" /> : undefined} onClick={() => void down()} />
        </>
      )}
    </Group>
  );
}

/** Lecteur vidéo : Media Hub (ExoPlayer) ou une application externe installée (VLC, MX Player…) */
function VideoPlayerChoice() {
  const s = useSettings();
  const [apps, setApps] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    if (s.videoPlayer === 'external' && apps === null) void listExternalPlayers().then(setApps);
  }, [s.videoPlayer, apps]);
  const known = new Set(KNOWN_PLAYERS.map((p) => p.id));
  const installed = apps ?? [];
  // Les lecteurs connus d'abord, puis les autres applications installées
  const sorted = [...installed.filter((a) => known.has(a.id)).sort((a, b) => KNOWN_PLAYERS.findIndex((p) => p.id === a.id) - KNOWN_PLAYERS.findIndex((p) => p.id === b.id)), ...installed.filter((a) => !known.has(a.id))];
  return (
    <>
      <Select
        k="videoPlayer"
        icon="sparkles"
        color="linear-gradient(135deg,#00c6ff,#0072ff)"
        title={tr("Lecteur vidéo")}
        sub={s.videoPlayer === 'external' ? tr("Passer l'intro, épisode suivant, mode nuit et limites du profil enfant ne fonctionnent que dans le lecteur Media Hub. La TV en direct et les téléchargements restent dans Media Hub.") : tr("Lit MKV, DTS, TrueHD, PGS, HDR et Dolby Vision sans transcodage, avec un repli automatique si un fichier pose problème.")}
        options={[['app', tr("Media Hub (recommandé)")], ['external', tr("Application externe")]]}
      />
      {s.videoPlayer === 'external' && (
        <label className="setting">
          <div className="ico" style={{ background: 'var(--surface-4)' }}><Icon name="film" size={19} /></div>
          <div className="b">
            <div className="t">{tr("Application")}</div>
            {apps !== null && installed.length === 0 ? <div className="s">{tr("Aucun lecteur vidéo installé. Installe VLC ou MX Player.")}</div> : s.externalApp && !RETURNS_POSITION.has(s.externalApp) ? <div className="s">{tr("Cette application ne renvoie pas la position : « Reprendre la lecture » ne sera pas mis à jour.")}</div> : null}
          </div>
          <select value={s.externalApp} onChange={(e) => setSetting('externalApp', e.target.value)}>
            <option value="">{tr("Demander à chaque fois")}</option>
            {sorted.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
            {s.externalApp && !installed.some((a) => a.id === s.externalApp) && <option value={s.externalApp}>{KNOWN_PLAYERS.find((p) => p.id === s.externalApp)?.name ?? s.externalApp}</option>}
          </select>
        </label>
      )}
    </>
  );
}

function Toggle_({ on, set, title, sub }: { on: boolean; set: (v: boolean) => void; title: string; sub?: string }) {
  return (
    <button className="setting" role="switch" aria-checked={on} onClick={() => set(!on)}>
      <div className="ico" style={{ background: 'var(--surface-4)' }}><Icon name="key" size={19} /></div>
      <div className="b"><div className="t">{title}</div>{sub && <div className="s">{sub}</div>}</div>
      <span className={`switch ${on ? 'on' : ''}`} />
    </button>
  );
}

/* ---------------------------------------------------------------- À propos */

function ImageDiag() {
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const failed = imgDiag.failed;
  const run = async () => {
    const url = failed[0];
    if (!url) return;
    setBusy(true);
    const out: string[] = [];
    const tryImg = (u: string) =>
      new Promise<string>((res) => {
        const im = new Image();
        const t0 = performance.now();
        const done = (r: string) => res(`${r} en ${Math.round(performance.now() - t0)} ms`);
        im.onload = () => done(tr("affichée ({0}×{1})", [im.naturalWidth, im.naturalHeight]));
        im.onerror = () => done(tr("refusée par la WebView"));
        setTimeout(() => done(tr("délai dépassé")), 15000);
        im.src = u;
      });
    out.push(tr("Image : {0}", [await tryImg(url)]));
    const plain = plainImageUrl(url);
    if (plain) out.push(tr("Sans redimensionnement : {0}", [await tryImg(plain)]));
    try {
      const r = await httpText(url, { timeoutMs: 15000 });
      out.push(tr("Requête directe : HTTP {0} · {1}{2}", [r.status, r.headers['Content-Type'] ?? r.headers['content-type'] ?? 'type inconnu', r.ok ? '' : ` · ${r.text.slice(0, 160)}`]));
    } catch (e) {
      out.push(tr("Requête directe : échec ({0})", [(e as Error).message]));
    }
    setLines(out);
    setBusy(false);
  };
  return (
    <Group title={tr("Images")}>
      <Row title={tr("Chargées")} value={String(imgDiag.ok)} />
      <Row title={tr("En échec")} value={String(failed.length)} sub={failed[0] ? redactUrl(failed[0]) : tr("Aucune")} />
      {failed.length > 0 && <Row icon="refresh" color="linear-gradient(135deg,#5b8cff,#3a5bd9)" title={busy ? tr("Test en cours…") : tr("Tester la dernière image en échec")} onClick={busy ? undefined : () => void run()} />}
      {lines.map((l) => <Row key={l} title={l} />)}
    </Group>
  );
}

function PinGate({ onOk }: { onOk: () => void }) {
  return (
    <div className="page">
      <TopBar back title={tr("Réglages verrouillés")} />
      <PinPad title={tr("Réglages verrouillés")} sub={tr("Saisis le code parental")} guard={`settings@${currentProfileId}`} onDone={async (p) => ((await unlock(p)) ? onOk() : false)} />
    </div>
  );
}

function Parental() {
  const s = useSettings();
  const [setting, setSettingPin] = useState<'new' | 'confirm' | null>(null);
  const [first, setFirst] = useState('');
  if (setting)
    return (
      <div className="page">
        <TopBar back title={tr("Code parental")} />
        <PinPad
          key={setting}
          title={setting === 'new' ? tr("Choisis un code") : tr("Confirme le code")}
          sub={tr("4 chiffres, demandés pour ouvrir les réglages")}
          onDone={(p) => {
            if (setting === 'new') {
              setFirst(p);
              setSettingPin('confirm');
              return;
            }
            if (p !== first) {
              toast(tr("Les deux codes sont différents"), 'err');
              setSettingPin('new');
              return false;
            }
            return hashPin(p).then(async (h) => {
              setSetting('parentalPin', h);
              await unlock(p);
              setSettingPin(null);
              toast(tr("Code parental activé"), 'ok');
            });
          }}
        />
      </div>
    );
  return (
    <div className="page">
      <TopBar back title={tr("Contrôle parental")} />
      <h1 className="page-title">{tr("Contrôle parental")}</h1>
      <p className="page-sub">{tr("Masque partout dans l'app (accueil, bibliothèques, recherche) les films et séries dont la classification dépasse l'âge choisi.")}</p>
      <div className="settings-group">
        <h3>{tr("Âge maximal")}</h3>
        <div className="segmented" style={{ width: '100%' }}>
          {([[0, tr("Aucun")], [7, '7'], [10, '10'], [12, '12'], [14, '14'], [16, '16']] as const).map(([v, l]) => (
            <button key={v} className={s.parentalMaxAge === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => { setSetting('parentalMaxAge', v); invalidateLibraries(); }}>{l}</button>
          ))}
        </div>
      </div>
      <Group>
        <Toggle k="parentalHideUnrated" icon="eye-off" title={tr("Masquer les titres sans classification")} sub={tr("Plus strict : certains titres n'ont pas d'âge renseigné sur le serveur")} />
      </Group>
      <Group title={tr("Code")}>
        <Row icon="lock" color="linear-gradient(135deg,#434343,#1f1f1f)" title={s.parentalPin ? tr("Changer le code") : tr("Définir un code")} sub={tr("Demandé pour ouvrir les réglages et modifier ces restrictions")} onClick={() => setSettingPin('new')} />
        {s.parentalPin && <Row icon="x" color="linear-gradient(135deg,#ff5a5f,#c0392b)" title={tr("Supprimer le code")} onClick={() => { setSetting('parentalPin', ''); relock(); toast(tr("Code supprimé"), 'ok'); }} />}
      </Group>
      <p className="page-sub" style={{ padding: '0 var(--pad)' }}>{tr("Astuce : sur Jellyfin, tu peux aussi créer un utilisateur enfant avec ses propres restrictions côté serveur.")}</p>
    </div>
  );
}

function About() {
  const [live, setLive] = useState('');
  useEffect(() => { void liveBundle().then(setLive); }, []);
  const caps = useMemo(() => {
    const v = document.createElement('video');
    const t = (m: string) => (v.canPlayType(m) ? 'oui' : 'non');
    return [
      ['HEVC / H.265', t('video/mp4; codecs="hvc1.1.6.L120.90"')],
      ['AV1', t('video/mp4; codecs="av01.0.08M.08"')],
      ['VP9', t('video/webm; codecs="vp9"')],
      [tr("HLS natif"), t('application/vnd.apple.mpegurl')],
      [tr("Plateforme"), Capacitor.isNativePlatform() ? tr("App {0}", [Capacitor.getPlatform()]) : tr("Navigateur")],
    ];
  }, []);
  return (
    <div className="page">
      <TopBar back title={tr("À propos")} />
      <div className="center" style={{ padding: '30px var(--pad) 10px', flexDirection: 'column', textAlign: 'center' }}>
        <div className="about-logo"><Logo size={84} /></div>
        <h1 className="page-title" style={{ fontSize: '1.6rem' }}>{tr("Media Hub")}</h1>
        <p className="page-sub">Version {APP_VERSION}</p>
        <button className="btn btn-soft btn-sm" style={{ marginTop: 10 }} onClick={showNews}><Icon name="sparkles" size={16} /> {tr("Nouveautés")}</button>
        <p className="page-sub" style={{ maxWidth: 420, margin: '10px auto 0' }}>{tr("Un seul lecteur pour Jellyfin, Plex, Kodi, la TV, tes NAS et tes podcasts. Sans serveur intermédiaire, sans compte, sans pub.")}</p>
      </div>
      {live && (
        <Group title={tr("Mise à jour rapide")}>
          <Row icon="zap" title={tr("Interface {0} installée sans réinstaller", [live])} sub={tr("En cas de souci, revenir à l'interface fournie avec l'APK.")} />
          <Row icon="rotate-ccw" title={tr("Revenir à l'interface d'origine")} onClick={() => { if (window.confirm(tr("Revenir à l'interface d'origine ? L'app va redémarrer."))) void resetLiveBundle(); }} />
        </Group>
      )}
      <ImageDiag />
      <Group title={tr("Décodage sur cet appareil")}>
        {caps.map(([k, v]) => <Row key={k} title={k} value={v} />)}
      </Group>
      <Group>
        <Row icon="github" color="#24292f" title={tr("Code source")} sub="github.com/nathplay15/universal-media-hub" onClick={() => window.open('https://github.com/nathplay15/universal-media-hub', '_blank')} />
        <Row icon="download" color="linear-gradient(135deg,#1fbf8f,#11998e)" title={tr("Dernière version (APK)")} onClick={() => window.open('https://github.com/nathplay15/universal-media-hub/releases/latest', '_blank')} />
      </Group>
      {canSelfUpdate() && <UpdatesGroup />}
      <div style={{ height: 40 }} />
    </div>
  );
}

/* --------------------------------------------------------------- Profils */

/** Réglages d'un profil enfant, modifiés depuis le profil parent */
/** Temps de lecture des 7 derniers jours d'un profil enfant */
function KidWeek({ id }: { id: string }) {
  const week = useMemo(() => weekOf(id), [id]);
  const max = Math.max(30, ...week.map((d) => d.minutes));
  const total = week.reduce((a, d) => a + d.minutes, 0);
  const fmt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
  return (
    <div className="settings-group">
      <h3>{tr("Cette semaine · {0}", [fmt(total)])}</h3>
      <div className="kid-week" role="img" aria-label={tr("Temps de lecture des 7 derniers jours : {0}", [fmt(total)])}>
        {week.map((d) => (
          <div key={d.day.toISOString()} className="kid-day">
            <span className="kid-min">{d.minutes ? fmt(d.minutes) : ''}</span>
            <div className="kid-bar"><div style={{ height: `${(d.minutes / max) * 100}%` }} /></div>
            <span className="kid-label">{d.day.toLocaleDateString(locale, { weekday: 'narrow' })}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Demandes faites par les enfants depuis leur recherche */
function KidAsks() {
  const asks = useStore(kidAsksStore);
  const { sources } = useApp();
  const hasSeerr = sources.some((x) => x.type === 'jellyseerr' && x.enabled);
  if (!asks.length || isKids) return null;
  return (
    <Group title={tr("Demandes des enfants")}>
      {asks.map((a) => (
        <Row key={a.id} icon="sparkles" title={`« ${a.query} »`} sub={`${a.name} · ${new Date(a.at).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-sm btn-accent" onClick={() => navigate(hasSeerr ? `/requests?tab=search&q=${encodeURIComponent(a.query)}` : `/search?q=${encodeURIComponent(a.query)}`)}>{hasSeerr ? tr("Demander") : tr("Chercher")}</button>
            <button className="icon-btn" onClick={() => dismissAsk(a.id)} aria-label={tr("Retirer")}><Icon name="x" size={18} /></button>
          </div>
        </Row>
      ))}
    </Group>
  );
}

function KidsEditor({ p, onBack }: { p: Profile; onBack: () => void }) {
  const { libraries } = useApp();
  const [cfg, setCfg] = useState(() => profileSettings(p.id));
  const allowed = (cfg.kidsLibraries as string[] | undefined) ?? [];
  const [titles, setTitles] = useState(() => kidTitles(p.id));
  const age = (cfg.parentalMaxAge as number | undefined) ?? 0;
  const set = (k: string, v: unknown) => {
    setProfileSetting(p.id, k, v);
    setCfg(profileSettings(p.id));
  };
  const libs = libraries.filter((l) => l.type !== 'channel');
  const toggle = (key: string) => {
    const base = allowed[0] === 'none' ? [] : allowed.length ? allowed : libs.map((l) => `${l.provider}:${l.id}`);
    const next = base.includes(key) ? base.filter((x) => x !== key) : [...base, key];
    set('kidsLibraries', next.length ? next : ['none']);
  };
  return (
    <div className="page">
      <TopBar back title={p.name} />
      <div className="page-head"><h1 className="page-title">{p.name}</h1><p className="page-sub">{tr("Profil enfant : grandes affiches, pas d'accès aux réglages, seulement les bibliothèques et l'âge choisis ici.")}</p></div>
      <div className="settings-group">
        <h3>{tr("Âge maximal")}</h3>
        <div className="segmented" style={{ width: '100%' }}>
          {([[0, tr("Aucun")], [7, '7'], [10, '10'], [12, '12'], [14, '14'], [16, '16']] as const).map(([v, l]) => (
            <button key={v} className={age === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => set('parentalMaxAge', v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="settings-group">
        <h3>{tr("Temps de lecture par jour")}</h3>
        <div className="segmented" style={{ width: '100%' }}>
          {([[0, tr("Illimité")], [30, '30m'], [60, '1h'], [90, '1h30'], [120, '2h'], [180, '3h']] as const).map(([v, l]) => (
            <button key={v} className={((cfg.kidsDailyMinutes as number | undefined) ?? 0) === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => set('kidsDailyMinutes', v)}>{l}</button>
          ))}
        </div>
      </div>
      <div className="settings-group">
        <h3>{tr("Heure du coucher")}</h3>
        <div className="segmented" style={{ width: '100%', flexWrap: 'wrap' }}>
          {([['', tr("Aucune")], ['19:30', '19:30'], ['20:00', '20:00'], ['20:30', '20:30'], ['21:00', '21:00'], ['21:30', '21:30'], ['22:00', '22:00']] as const).map(([v, l]) => (
            <button key={v} className={((cfg.kidsBedtime as string | undefined) ?? '') === v ? 'active' : ''} style={{ flex: 1 }} onClick={() => set('kidsBedtime', v)}>{l}</button>
          ))}
        </div>
        <p className="page-sub" style={{ margin: '8px 4px 0', fontSize: '.84rem' }}>
          {tr("Seul le temps de lecture compte. Une fois la limite atteinte (ou après l'heure du coucher, jusqu'à 7 h), l'app affiche un écran de fin ; un parent peut accorder 30 minutes de plus avec son code.")}
          {!listProfiles().some((x) => !x.kids && x.pin) && <b> {tr("Mets un code sur ton profil pour que l'enfant ne puisse pas le débloquer seul.")}</b>}
        </p>
      </div>
      <Group title={tr("Donner du temps à distance")}>
        <div className="setting" style={{ gap: 8, flexWrap: 'wrap' }}>
          {[15, 30, 60].map((m) => <button key={m} className="btn btn-soft btn-sm" onClick={() => void giveTime(p.name, m).then(() => toast(tr("{0} minutes accordées à {1}", [m, p.name]), 'ok')).catch((e: Error) => toast(e.message, 'err'))}><Icon name="plus" size={16} /> {m} min</button>)}
          <div className="s" style={{ width: '100%' }}>{tr("Fonctionne sur tous ses appareils qui utilisent le même serveur Jellyfin ou Emby, avec un profil du même prénom. Tu es aussi prévenu quand l'enfant demande.")}</div>
        </div>
      </Group>
      <Group title={tr("Titres autorisés un par un")}>
        {titles.map((t) => <Row key={t.id} icon="film" title={t.title} sub={t.year}><button className="icon-btn" aria-label={tr("Retirer")} onClick={() => { setKidTitle(p.id, t, false); setTitles(kidTitles(p.id)); }}><Icon name="x" size={18} /></button></Row>)}
        <Row title={titles.length ? tr("Pour en ajouter : appui long sur une affiche") : tr("Aucun pour l'instant")} sub={tr("Appui long sur un film ou une série → Autoriser pour {0}. Ces titres passent avant l'âge et les bibliothèques.", [p.name])} />
        <Row icon={allowed[0] === 'none' ? 'check-circle-fill' : 'check-circle'} color={allowed[0] === 'none' ? 'var(--accent)' : undefined} title={tr("Seulement ces titres")} sub={tr("Aucune bibliothèque entière")} onClick={() => set('kidsLibraries', allowed[0] === 'none' ? [] : ['none'])} />
      </Group>
      <KidWeek id={p.id} />
      <Group title={tr("Bibliothèques autorisées")}>
        {libs.map((l) => {
          const key = `${l.provider}:${l.id}`;
          const on = !allowed.length || allowed.includes(key);
          return <Row key={key} icon={on ? 'check-circle-fill' : 'check-circle'} color={on ? 'var(--accent)' : undefined} title={l.name} sub={l.sourceName} onClick={() => toggle(key)} />;
        })}
        {!libs.length && <Row title={tr("Aucune bibliothèque")} />}
      </Group>
      <div className="center" style={{ padding: 10 }}><button className="btn btn-soft" onClick={onBack}>{tr("Terminé")}</button></div>
      <div style={{ height: 40 }} />
    </div>
  );
}

function ProfilesSection() {
  const { libraries } = useApp();
  const [kidsFor, setKidsFor] = useState<Profile | null>(null);
  const [list, setList] = useState(listProfiles);
  const [pinFor, setPinFor] = useState<{ id: string; step: 'new' | 'confirm'; first?: string } | null>(null);
  const reload = () => setList(listProfiles());
  const [bio, setBio] = useState(false);
  useEffect(() => void biometricAvailable().then(setBio), []);
  const nameOf = (p: Profile) => p.name || tr("Principal");
  const create = () => {
    const name = window.prompt(tr("Nom du profil"))?.trim();
    if (!name) return;
    addProfile(name);
    reload();
    toast(tr("Profil « {0} » créé", [name]), 'ok');
  };
  const createKids = () => {
    const name = window.prompt(tr("Prénom de l'enfant"))?.trim();
    if (!name) return;
    const libs = libraries.filter((l) => ['movie', 'show', 'collection', 'video'].includes(l.type)).map((l) => `${l.provider}:${l.id}`);
    const kid = addKidsProfile(name, libs);
    reload();
    toast(tr("Profil enfant « {0} » créé", [name]), 'ok');
    // Sans code sur ce profil, l'enfant pourrait y revenir : on propose d'en mettre un tout de suite
    if (!currentProfile().pin) setPinFor({ id: currentProfileId, step: 'new' });
    else setKidsFor(kid);
  };
  const rename = (p: Profile) => {
    const name = window.prompt(tr("Nom du profil"), nameOf(p))?.trim();
    if (!name) return;
    updateProfile(p.id, { name });
    reload();
  };
  const remove = (p: Profile) => {
    if (!confirm(tr("Supprimer le profil « {0} » et toutes ses données (sources, historique, Ma liste) ?", [nameOf(p)]))) return;
    deleteProfile(p.id);
    reload();
  };
  if (kidsFor) return <KidsEditor p={kidsFor} onBack={() => setKidsFor(null)} />;
  if (pinFor)
    return (
      <div className="page">
        <TopBar back title={tr("Code du profil")} />
        <PinPad
          key={pinFor.step}
          title={pinFor.step === 'new' ? tr("Choisis un code") : tr("Confirme le code")}
          sub={pinFor.id === currentProfileId && !currentProfile().pin ? tr("Protège ton profil : sans code, l'enfant pourrait quitter son profil") : tr("4 chiffres, demandés pour ouvrir ce profil")}
          onDone={(p) => {
            if (pinFor.step === 'new') {
              setPinFor({ ...pinFor, step: 'confirm', first: p });
              return;
            }
            if (p !== pinFor.first) {
              toast(tr("Les deux codes sont différents"), 'err');
              setPinFor({ id: pinFor.id, step: 'new' });
              return false;
            }
            return hashPin(p).then((pin) => {
              updateProfile(pinFor.id, { pin });
              setPinFor(null);
              reload();
              toast(tr("Code activé"), 'ok');
            });
          }}
        />
      </div>
    );
  return (
    <div className="page">
      <TopBar back title={tr("Profils")} />
      <div className="page-head"><h1 className="page-title">{tr("Profils")}</h1><p className="page-sub">{tr("Chaque profil a ses propres sources (son compte Jellyfin, Plex…), son historique, Ma liste et ses réglages. Les téléchargements sont partagés.")}</p></div>
      {list.map((p) => (
        <Group key={p.id} title={p.id === currentProfileId ? tr("Profil actuel") : undefined}>
          <Row title={<span style={{ display: 'flex', alignItems: 'center', gap: 12 }}><ProfileAvatar p={p} size={36} />{nameOf(p)}</span>} sub={[p.kids ? tr("Profil enfant") : '', p.pin ? tr("Protégé par un code") : ''].filter(Boolean).join(' · ') || undefined} value={p.id === currentProfileId ? undefined : tr("Ouvrir")} onClick={p.id === currentProfileId ? undefined : () => switchProfile(p.id)} />
          {p.kids && p.id !== currentProfileId && <Row icon="shield" color="linear-gradient(135deg,#1fbf8f,#0b8f6a)" title={tr("Bibliothèques, âge et temps d'écran")} onClick={() => setKidsFor(p)} />}
          <Row icon="sliders" title={tr("Renommer")} onClick={() => rename(p)} />
          <label className="setting" style={{ cursor: 'pointer' }}>
            <div className="ico" style={{ background: 'var(--surface-4)' }}><Icon name="image" size={19} /></div>
            <div className="b"><div className="t">{p.photo ? tr("Changer la photo") : tr("Ajouter une photo")}</div></div>
            <input type="file" accept="image/*" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void squarePhoto(f).then((photo) => { updateProfile(p.id, { photo }); reload(); }).catch((err: Error) => toast(err.message, 'err'));
            }} />
          </label>
          {p.photo && <Row icon="trash" title={tr("Retirer la photo")} onClick={() => { updateProfile(p.id, { photo: undefined }); reload(); }} />}
          {p.pin && bio && (
            <Row icon="fingerprint" title={tr("Ouvrir avec l'empreinte")} sub={tr("Le code reste possible. Toute empreinte enregistrée sur l'appareil pourra ouvrir ce profil.")} onClick={() => { updateProfile(p.id, { bio: !p.bio }); reload(); }}>
              <span className={`switch ${p.bio ? 'on' : ''}`} />
            </Row>
          )}
          {p.pin ? <Row icon="unlock" title={tr("Retirer le code")} onClick={() => { updateProfile(p.id, { pin: undefined, bio: undefined }); reload(); }} /> : <Row icon="lock" title={tr("Protéger par un code")} onClick={() => setPinFor({ id: p.id, step: 'new' })} />}
          {p.id !== MAIN && p.id !== currentProfileId && <Row icon="trash" color="var(--danger, #e5484d)" title={tr("Supprimer le profil")} onClick={() => remove(p)} />}
        </Group>
      ))}
      <KidAsks />
      <Group>
        <Row icon="plus" color="linear-gradient(135deg,#ff9a44,#fc6076)" title={tr("Ajouter un profil")} onClick={create} />
        <Row icon="sparkles" color="linear-gradient(135deg,#3a9bff,#1fbf8f)" title={tr("Ajouter un profil enfant")} sub={tr("Grandes affiches, bibliothèques choisies, pas de réglages")} onClick={createKids} />
      </Group>
      <div style={{ height: 40 }} />
    </div>
  );
}

/* --------------------------------------------------------------- Services */

function ScrobbleBlock() {
  const s = useSettings();
  const [lb, setLb] = useState(s.listenbrainzToken);
  const [key, setKey] = useState(s.lastfmKey);
  const [secret, setSecret] = useState(s.lastfmSecret);
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState<'lb' | 'lfm' | null>(null);
  const saveLb = async () => {
    setSetting('listenbrainzToken', lb.trim());
    if (!lb.trim()) return toast(tr("ListenBrainz désactivé"), 'info');
    setBusy('lb');
    try {
      const name = await testListenbrainz(lb);
      toast(tr("ListenBrainz connecté{0}", [name ? ` : ${name}` : '']), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };
  const loginLfm = async () => {
    setSetting('lastfmKey', key.trim());
    setSetting('lastfmSecret', secret.trim());
    setBusy('lfm');
    try {
      const name = await lastfmLogin(user.trim(), pw);
      setPw('');
      toast(tr("Last.fm connecté : {0}", [name]), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Group title={tr("Scrobbling")}>
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Les morceaux écoutés sont ajoutés à ton historique Last.fm ou ListenBrainz (après la moitié du morceau ou 4 minutes). Les radios, podcasts et livres audio ne sont pas envoyés.")}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void saveLb(); }}>
          <div className="field">
            <label htmlFor="f-lb">{tr("Jeton ListenBrainz")}</label>
            <input id="f-lb" value={lb} onChange={(e) => setLb(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={tr("listenbrainz.org → Paramètres → Jeton utilisateur")} />
          </div>
          <button className="btn btn-accent" type="submit" disabled={busy === 'lb'}>{busy === 'lb' ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Enregistrer")}</button>
        </form>
      </div>
      <div className="setting" style={{ display: 'block' }}>
        {s.lastfmSession ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
            <div><b>Last.fm</b><div className="muted" style={{ fontSize: '.85rem' }}>{tr("Connecté : {0}", [s.lastfmUser])}</div></div>
            <button className="btn btn-soft btn-sm" onClick={() => { setSetting('lastfmSession', ''); setSetting('lastfmUser', ''); }}>{tr("Déconnecter")}</button>
          </div>
        ) : (
          <form className="form" onSubmit={(e) => { e.preventDefault(); void loginLfm(); }}>
            <p className="page-sub" style={{ margin: '0 0 10px' }}>{tr("Last.fm demande à chacun de créer sa propre clé (gratuite) : last.fm/api/account/create, puis copie la clé API et le secret ici.")}</p>
            <div className="field"><label htmlFor="f-lfk">{tr("Clé API Last.fm")}</label><input id="f-lfk" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} /></div>
            <div className="field"><label htmlFor="f-lfs">{tr("Secret partagé")}</label><input id="f-lfs" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" /></div>
            <div className="field"><label htmlFor="f-lfu">{tr("Utilisateur Last.fm")}</label><input id="f-lfu" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" autoCapitalize="off" /></div>
            <div className="field"><label htmlFor="f-lfp">{tr("Mot de passe")}</label><input id="f-lfp" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" /></div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button className="btn btn-accent" type="submit" disabled={busy === 'lfm' || !key.trim() || !secret.trim() || !user.trim() || !pw}>{busy === 'lfm' ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Se connecter")}</button>
              <button className="btn btn-soft" type="button" onClick={() => openExternal('https://www.last.fm/api/account/create')}><Icon name="link" size={16} /> last.fm</button>
            </div>
            <div className="hint">{tr("Le mot de passe sert une seule fois à ouvrir la session : il n'est pas gardé.")}</div>
          </form>
        )}
      </div>
    </Group>
  );
}

/** Données mobiles estimées pour les vidéos, ce mois-ci et le mois dernier */
function mobileUsage(): string {
  const all = mobileDataStore.get();
  const now = new Date();
  const cur = all[monthKey(now)] ?? 0;
  const prev = all[monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))] ?? 0;
  const fmt = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} Go` : `${Math.round(mb)} Mo`);
  return prev ? tr("Ce mois-ci : {0} (mois dernier : {1}).", [fmt(cur), fmt(prev)]) : tr("Ce mois-ci : {0}.", [fmt(cur)]);
}

/** Plage horaire sans notification (elles arrivent à la fin de la plage) */
function QuietHours() {
  const s = useSettings();
  const on = !!(s.quietFrom && s.quietTo);
  return (
    <>
      <Row icon="moon" title={tr("Heures calmes")} sub={tr("Pas de notification pendant la nuit : elles arrivent le matin")} onClick={() => { setSetting('quietFrom', on ? '' : '22:00'); setSetting('quietTo', on ? '' : '08:00'); }}>
        <span className={`switch ${on ? 'on' : ''}`} />
      </Row>
      {on && (
        <div className="setting" style={{ gap: 10 }}>
          <label style={{ flex: 1 }} htmlFor="f-qf">{tr("De")}</label>
          <input id="f-qf" type="time" value={s.quietFrom} onChange={(e) => e.target.value && setSetting('quietFrom', e.target.value)} />
          <label htmlFor="f-qt">{tr("à")}</label>
          <input id="f-qt" type="time" value={s.quietTo} onChange={(e) => e.target.value && setSetting('quietTo', e.target.value)} />
        </div>
      )}
    </>
  );
}

/** Ville de la météo affichée sur l'économiseur d'écran (Open-Meteo, sans clé) */
function WeatherCity() {
  const s = useSettings();
  const [city, setCity] = useState(s.weatherCity);
  const save = async () => {
    setSetting('weatherCity', city.trim());
    if (!city.trim()) return toast(tr("Météo désactivée"), 'info');
    const w = await weatherFor(city).catch(() => null);
    toast(w ? `${weatherIcon(w.code)} ${w.temp}° · ${w.place}` : tr("Ville introuvable"), w ? 'ok' : 'err');
  };
  return (
    <div className="setting" style={{ display: 'block' }}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field">
          <label htmlFor="f-weather">{tr("Météo sur l'économiseur : ta ville")}</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input id="f-weather" value={city} placeholder={tr("ex. Lyon")} onChange={(e) => setCity(e.target.value)} autoComplete="off" style={{ flex: 1 }} />
            <button className="btn btn-soft" type="submit"><Icon name="check" size={18} /></button>
          </div>
        </div>
      </form>
    </div>
  );
}

function DogBlock() {
  const s = useSettings();
  const [key, setKey] = useState(s.dddKey);
  const save = async () => {
    setSetting('dddKey', key.trim());
    if (!key.trim()) return toast(tr("Avertissements désactivés"), 'info');
    await testDogKey().then(() => toast(tr("Clé valide : les avertissements s'affichent sur les fiches"), 'ok'), (e: Error) => toast(e.message, 'err'));
  };
  return (
    <Group title="Does the Dog Die">
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Avertissements de contenu sur les fiches : violence, animaux blessés, lumières clignotantes… Clé gratuite dans ton profil sur doesthedogdie.com.")}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="field">
            <label htmlFor="f-ddd">{tr("Clé API")}</label>
            <input id="f-ddd" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-accent" type="submit"><Icon name="check" size={18} /> {tr("Enregistrer")}</button>
            <button className="btn btn-soft" type="button" onClick={() => openExternal('https://www.doesthedogdie.com/api')}><Icon name="link" size={16} /> doesthedogdie.com</button>
          </div>
        </form>
      </div>
    </Group>
  );
}

/** Home Assistant : scène au lancement, à la pause et à l'arrêt d'un film */
function HomeAssistantBlock() {
  const c = useStore(haStore);
  const [url, setUrl] = useState(c.url);
  const [token, setToken] = useState('');
  const [list, setList] = useState<HaEntity[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (c.token) void haToken().then((t) => haEntities(c.url, t)).then(setList).catch((e: Error) => toast(e.message, 'err'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const connect = async () => {
    setBusy(true);
    try {
      setList(await haConnect(url.trim(), token.trim() || (await haToken())));
      setToken('');
      toast(tr("Home Assistant connecté"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const pick = (k: HaMoment, label: string) => (
    <div className="field" key={k}>
      <label htmlFor={`f-ha-${k}`}>{label}</label>
      <div className="ha-pick">
        <select id={`f-ha-${k}`} value={c[k]} onChange={(e) => haStore.set((x) => ({ ...x, [k]: e.target.value }))}>
          <option value="">{tr("Rien")}</option>
          {c[k] && !list?.some((e) => e.id === c[k]) && <option value={c[k]}>{c[k]}</option>}
          {list?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        {c[k] && <button type="button" className="icon-btn" onClick={() => void haRun(c[k]).then(() => toast(tr("Envoyé"), 'ok'), (e: Error) => toast(e.message, 'err'))} aria-label={tr("Essayer")}><Icon name="play" size={19} /></button>}
      </div>
    </div>
  );
  return (
    <Group title="Home Assistant">
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Baisse les lumières quand un film commence, rallume-les à la pause : choisis une scène, un script ou une automatisation. Réglage propre à cet appareil.")}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <div className="field"><label htmlFor="f-ha-url">{tr("Adresse du serveur")}</label><input id="f-ha-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://homeassistant.local:8123" inputMode="url" autoCapitalize="off" autoComplete="off" /></div>
          <div className="field"><label htmlFor="f-ha-token">{tr("Jeton d'accès longue durée")}</label><input id="f-ha-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={c.token ? '••••••••' : ''} autoComplete="off" /><div className="hint">{tr("Home Assistant → ton profil → Sécurité → Jetons d'accès longue durée.")}</div></div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-accent" type="submit" disabled={busy || !url.trim() || (!token.trim() && !c.token)}>{busy ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Connecter")}</button>
            {c.token && <button className="btn btn-soft" type="button" onClick={() => { haStore.set({ url: '', token: '', play: '', pause: '', stop: '' }); setUrl(''); setList(null); }}>{tr("Oublier")}</button>}
          </div>
          {c.token && <>{pick('play', tr("Quand un film commence ou reprend"))}{pick('pause', tr("Quand il est en pause"))}{pick('stop', tr("Quand il s'arrête"))}</>}
        </form>
      </div>
    </Group>
  );
}

/** Animés : épisodes hors histoire (sans compte), avancement vers AniList et MyAnimeList */
function AnimeBlock() {
  const s = useSettings();
  const [ani, setAni] = useState('');
  const [mal, setMal] = useState('');
  const verifier = useRef('');
  const run = (f: () => Promise<string>) => void f().then((n) => toast(tr("Connecté : {0}", [n]), 'ok'), (e: Error) => toast(e.message, 'err'));
  const field = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} value={value} onChange={(e) => set(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
    </div>
  );
  return (
    <Group title={tr("Animés")}>
      <Toggle k="animeFiller" icon="tv" title={tr("Signaler les épisodes hors histoire")} sub={tr("Pour les séries animées japonaises, d'après AniList et MyAnimeList (le titre de la série leur est envoyé)")} />
      <Toggle k="mangaSync" icon="book-open" title={tr("Envoyer les mangas lus")} sub={tr("Un tome ou un chapitre lu jusqu'au bout avance sur AniList et MyAnimeList, s'ils sont connectés")} />
      {s.anilistToken ? (
        <Row icon="check-circle-fill" color="var(--accent)" title="AniList" sub={tr("Connecté : {0}", [s.anilistUser])}><button className="btn btn-soft btn-sm" onClick={() => { setSetting('anilistToken', ''); setSetting('anilistUser', ''); }}>{tr("Déconnecter")}</button></Row>
      ) : (
        <div className="setting" style={{ display: 'block' }}>
          <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("AniList : crée une application (gratuit) sur anilist.co → Settings → Developer, avec l'adresse de retour https://anilist.co/api/v2/oauth/pin, puis colle ici son identifiant et le code affiché.")}</p>
          <div className="form">
            {field('f-ani-id', 'Client ID AniList', s.anilistClientId, (v) => setSetting('anilistClientId', v.trim()))}
            <button className="btn btn-soft" disabled={!s.anilistClientId} onClick={() => openExternal(anilistAuthUrl(s.anilistClientId))}><Icon name="link" size={16} /> {tr("1. Autoriser sur AniList")}</button>
            {field('f-ani-tk', tr("2. Code affiché par AniList"), ani, setAni)}
            <button className="btn btn-accent" disabled={!ani.trim()} onClick={() => run(async () => { const t = readToken(ani); const n = await anilistName(t); setSetting('anilistToken', t); setSetting('anilistUser', n); setAni(''); return n; })}><Icon name="check" size={18} /> {tr("Se connecter")}</button>
          </div>
        </div>
      )}
      {s.malToken ? (
        <Row icon="check-circle-fill" color="var(--accent)" title="MyAnimeList" sub={tr("Connecté : {0}", [s.malUser])}><button className="btn btn-soft btn-sm" onClick={() => { setSetting('malToken', ''); setSetting('malRefresh', ''); setSetting('malUser', ''); }}>{tr("Déconnecter")}</button></Row>
      ) : (
        <div className="setting" style={{ display: 'block' }}>
          <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("MyAnimeList : crée une application sur myanimelist.net/apiconfig (type « other », adresse de retour http://localhost). Après l'autorisation, la page ne s'ouvre pas : c'est normal, copie son adresse et colle-la ici.")}</p>
          <div className="form">
            {field('f-mal-id', 'Client ID MyAnimeList', s.malClientId, (v) => setSetting('malClientId', v.trim()))}
            <button className="btn btn-soft" disabled={!s.malClientId} onClick={() => { verifier.current = malVerifier(); sessionStorage.setItem('umh_mal_v', verifier.current); openExternal(malAuthUrl(s.malClientId, verifier.current)); }}><Icon name="link" size={16} /> {tr("1. Autoriser sur MyAnimeList")}</button>
            {field('f-mal-code', tr("2. Adresse de la page qui ne s'ouvre pas"), mal, setMal)}
            <button className="btn btn-accent" disabled={!mal.trim()} onClick={() => run(async () => { const n = await malLogin(s.malClientId, mal, verifier.current || (sessionStorage.getItem('umh_mal_v') ?? '')); setSetting('malUser', n); setMal(''); return n; })}><Icon name="check" size={18} /> {tr("Se connecter")}</button>
          </div>
        </div>
      )}
    </Group>
  );
}

function OmdbBlock() {
  const s = useSettings();
  const [key, setKey] = useState(s.omdbKey);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setSetting('omdbKey', key.trim());
    if (!key.trim()) return toast(tr("OMDb désactivé"), 'info');
    setBusy(true);
    try {
      await testOmdbKey();
      toast(tr("Clé OMDb valide : notes IMDb et Rotten Tomatoes affichées sur les fiches"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group title="OMDb">
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Ajoute les notes IMDb, Rotten Tomatoes et Metacritic sur les fiches des films et séries. Clé gratuite (1 000 fiches par jour) sur omdbapi.com.")}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="field">
            <label htmlFor="f-omdb">{tr("Clé API OMDb")}</label>
            <input id="f-omdb" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-accent" type="submit" disabled={busy}>{busy ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Enregistrer")}</button>
            <button className="btn btn-soft" type="button" onClick={() => openExternal('https://www.omdbapi.com/apikey.aspx')}><Icon name="link" size={16} /> omdbapi.com</button>
          </div>
        </form>
      </div>
    </Group>
  );
}

function YoutubeBlock() {
  const s = useSettings();
  const [key, setKey] = useState(s.youtubeKey);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setSetting('youtubeKey', key.trim());
    if (!key.trim()) return toast(tr("Recherche YouTube désactivée"), 'info');
    setBusy(true);
    try {
      await testYoutubeKey();
      toast(tr("Clé YouTube valide : la recherche est prête"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group title="YouTube">
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Suivre des chaînes marche sans clé. Pour chercher, crée une clé gratuite sur Google Cloud et active « YouTube Data API v3 » (environ 100 recherches par jour).")}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="field">
            <label htmlFor="f-yt">{tr("Clé API YouTube")}</label>
            <input id="f-yt" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-accent" type="submit" disabled={busy}>{busy ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Enregistrer")}</button>
            <button className="btn btn-soft" type="button" onClick={() => openExternal('https://console.cloud.google.com/apis/library/youtube.googleapis.com')}><Icon name="link" size={16} /> Google Cloud</button>
          </div>
        </form>
      </div>
    </Group>
  );
}

function SpotifyBlock() {
  const s = useSettings();
  const on = useStore(spotifyAuth, (a) => !!a);
  const [id, setId] = useState(s.spotifyClientId);
  if (!Capacitor.isNativePlatform()) return null; // le retour de connexion passe par l'app Android
  const login = async () => {
    setSetting('spotifyClientId', id.trim());
    await spotifyLogin().catch((e: Error) => toast(e.message, 'err'));
  };
  return (
    <Group title="Spotify">
      <div className="setting" style={{ display: 'block' }}>
        <p className="page-sub" style={{ margin: '0 0 12px' }}>{on ? tr("Connecté. Ta bibliothèque est dans Explorer → Spotify.") : tr("Crée une application sur developer.spotify.com (compte Premium demandé par Spotify), ajoute l'adresse de retour {0} et coche « Web API », puis colle ici son Client ID.", [SPOTIFY_REDIRECT])}</p>
        {on ? <button className="btn btn-soft" onClick={spotifyLogout}>{tr("Déconnecter")}</button> : (
          <form className="form" onSubmit={(e) => { e.preventDefault(); void login(); }}>
            <div className="field">
              <label htmlFor="f-spotify">Client ID</label>
              <input id="f-spotify" value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button className="btn btn-accent" type="submit"><Icon name="link" size={18} /> {tr("Connecter Spotify")}</button>
              <button className="btn btn-soft" type="button" onClick={() => openExternal('https://developer.spotify.com/dashboard')}>developer.spotify.com</button>
            </div>
          </form>
        )}
      </div>
    </Group>
  );
}

function ServicesSection() {
  const s = useSettings();
  const [key, setKey] = useState(s.tmdbKey);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setSetting('tmdbKey', key.trim());
    if (!key.trim()) return toast(tr("TMDB désactivé"), 'info');
    setBusy(true);
    try {
      await testTmdbKey();
      toast(tr("Clé TMDB valide : les fiches sont enrichies"), 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page">
      <TopBar back title={tr("Services")} />
      <div className="page-head"><h1 className="page-title">{tr("Services")}</h1></div>
      <Group title="TMDB">
        <div className="setting" style={{ display: 'block' }}>
          <p className="page-sub" style={{ margin: '0 0 12px' }}>{tr("Avec une clé TMDB (gratuite), les fiches des films et séries affichent la bande-annonce, où les regarder en streaming, la distribution et des recommandations, même sans Seerr.")}</p>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <div className="field">
              <label htmlFor="f-tmdb">{tr("Clé API TMDB")}</label>
              <div className="pw-wrap">
                <input id="f-tmdb" type={show ? 'text' : 'password'} value={key} onChange={(e) => setKey(e.target.value)} placeholder={tr("Clé API (v3) ou jeton d'accès (v4)")} autoComplete="off" />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? tr("Masquer") : tr("Afficher")}><Icon name={show ? 'eye-off' : 'eye'} size={20} /></button>
              </div>
              <div className="hint">{tr("themoviedb.org → compte → Paramètres → API → demande une clé (usage personnel).")}</div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button className="btn btn-accent" type="submit" disabled={busy}>{busy ? <div className="spinner sm" /> : <Icon name="check" size={18} />} {tr("Enregistrer")}</button>
              <button className="btn btn-soft" type="button" onClick={() => openExternal('https://www.themoviedb.org/settings/api')}><Icon name="link" size={16} /> themoviedb.org</button>
            </div>
          </form>
        </div>
      </Group>
      <OmdbBlock />
      <DogBlock />
      <AnimeBlock />
      <YoutubeBlock />
      <SpotifyBlock />
      <ScrobbleBlock />
      <TraktBlock />
      <SimklBlock />
      <HomeAssistantBlock />
      <div style={{ height: 40 }} />
    </div>
  );
}
