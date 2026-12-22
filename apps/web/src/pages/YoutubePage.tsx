import { useEffect, useState } from 'react';
import { channelFeed, latestVideos, parseYtLink, resolveChannel, searchYoutube, toggleChannel, ytChannels, type YtChannel, type YtVideo } from '../lib/youtube';
import { audioStore } from '../player/audioStore';
import { openExternal } from '../lib/external';
import { useSettings, useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { locale, tr } from '../i18n';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Empty } from '../ui/Empty';
import { SkeletonList } from '../ui/Skeleton';
import { toast } from '../ui/toast';

function Video({ v }: { v: YtVideo }) {
  return (
    <button className="list-item" onClick={() => navigate(`/youtube?v=${v.id}&t=${encodeURIComponent(v.title)}&c=${v.channelId}`)}>
      <div className="list-thumb"><Img src={v.thumb} fallback={<Icon name="play" size={20} />} /></div>
      <div className="list-body">
        <div className="list-title">{v.title}</div>
        <div className="list-sub">{v.channel}{v.date ? ` · ${new Date(v.date).toLocaleDateString(locale)}` : ''}</div>
      </div>
    </button>
  );
}

function Channel({ c, on }: { c: YtChannel; on: boolean }) {
  return (
    <div className="list-item">
      <div className="list-thumb sq"><Img src={c.thumb} fallback={<Icon name="user" size={20} />} /></div>
      <button className="list-body" onClick={() => navigate(`/youtube?c=${c.id}`)}><div className="list-title">{c.title}</div></button>
      <button className={`btn btn-sm ${on ? 'btn-soft' : 'btn-accent'}`} onClick={() => toggleChannel(c)}>
        {on ? <><Icon name="check" size={16} /> {tr("Abonné")}</> : <><Icon name="plus" size={16} /> {tr("S'abonner")}</>}
      </button>
    </div>
  );
}

/** Une vidéo (lecteur officiel) ou une chaîne */
function Watch({ video, title, channel }: { video: string; title: string; channel: string }) {
  const [feed, setFeed] = useState<{ title: string; videos: YtVideo[] } | null>(null);
  const subs = useStore(ytChannels, (l) => l);
  useEffect(() => {
    setFeed(null);
    if (channel) channelFeed(channel).then(setFeed).catch((e: Error) => { setFeed({ title: '', videos: [] }); if (!video) toast(e.message, 'err'); });
  }, [channel]); // eslint-disable-line react-hooks/exhaustive-deps
  // Deux sons en même temps, jamais
  useEffect(() => {
    if (video) audioStore.set((x) => ({ ...x, playing: false }));
  }, [video]);
  const known = subs.find((c) => c.id === channel);
  const name = feed?.title || known?.title || '';
  return (
    <div className="page yt-page">
      <TopBar back title={title || name || 'YouTube'} />
      {video && (
        <>
          <div className="yt-frame">
            <iframe src={`https://www.youtube.com/embed/${video}?autoplay=1&playsinline=1&rel=0`} title={title || 'YouTube'} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
          </div>
          {title && <h1 className="page-title" style={{ fontSize: 20, margin: '14px 0 10px' }}>{title}</h1>}
          <button className="btn btn-soft" onClick={() => openExternal(`https://www.youtube.com/watch?v=${video}`)}><Icon name="share" size={16} /> {tr("Ouvrir dans YouTube")}</button>
        </>
      )}
      {channel && name && <div className="sub" style={{ marginTop: 14 }}><Channel c={known ?? { id: channel, title: name }} on={!!known} /></div>}
      {channel && (feed ? feed.videos.filter((v) => v.id !== video).map((v) => <Video key={v.id} v={v} />) : <SkeletonList />)}
    </div>
  );
}

function Browse() {
  const { youtubeKey } = useSettings();
  const subs = useStore(ytChannels, (l) => l);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ videos: YtVideo[]; channels: YtChannel[] } | null>(null);
  const [latest, setLatest] = useState<YtVideo[] | null>(null);
  const [err, setErr] = useState('');
  const [manage, setManage] = useState(false);
  const ids = subs.map((c) => c.id).join();
  useEffect(() => {
    let alive = true;
    setErr('');
    latestVideos(ytChannels.get()).then((v) => alive && setLatest(v)).catch((e: Error) => { if (alive) { setLatest([]); setErr(e.message); } });
    return () => { alive = false; };
  }, [ids]);

  // Une recherche coûte cher en quota (100 par jour) : seulement à la validation, jamais pendant la frappe
  const go = async () => {
    const t = q.trim();
    if (!t) return;
    const link = parseYtLink(t);
    if (link?.video) return navigate(`/youtube?v=${link.video}`);
    setBusy(true);
    try {
      if (link) {
        const c = await resolveChannel(link);
        navigate(`/youtube?c=${c.id}`);
      } else if (!youtubeKey) toast(tr("Pour chercher, ajoute ta clé YouTube (Réglages → Services)"), 'info');
      else setRes(await searchYoutube(t));
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page yt-page">
      <TopBar back title="YouTube" />
      <div className="page-head"><h1 className="page-title">YouTube</h1></div>
      <div className="searchbar" style={{ height: 46, marginBottom: 12 }}>
        <Icon name="search" size={20} />
        <input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setRes(null); }} placeholder={youtubeKey ? tr("Chercher, ou coller un lien YouTube") : tr("Coller le lien d'une vidéo ou d'une chaîne")} enterKeyHint="search" onKeyDown={(e) => e.key === 'Enter' && void go()} />
        {busy && <div className="spinner sm" />}
        {q && <button className="icon-btn" onClick={() => { setQ(''); setRes(null); }} aria-label={tr("Effacer")}><Icon name="x" size={18} /></button>}
      </div>
      {!youtubeKey && !res && <button className="btn btn-soft btn-sm" style={{ marginBottom: 14 }} onClick={() => navigate('/settings/services')}><Icon name="key" size={16} /> {tr("Ajouter une clé pour chercher sur YouTube")}</button>}
      {res ? (
        <>
          {res.channels.map((c) => <Channel key={c.id} c={c} on={subs.some((x) => x.id === c.id)} />)}
          {res.videos.map((v) => <Video key={v.id} v={v} />)}
          {!res.channels.length && !res.videos.length && <Empty icon="search" title={tr("Aucun résultat")} />}
        </>
      ) : !subs.length ? (
        <Empty icon="play" title={tr("Aucune chaîne suivie")} text={tr("Abonne-toi à des chaînes ici : leurs dernières vidéos s'affichent sans compte Google.")} />
      ) : (
        <>
          <div className="yt-head"><h2 className="section-title">{manage ? tr("Mes chaînes") : tr("Dernières vidéos")}</h2><button className="btn btn-soft btn-sm" onClick={() => setManage(!manage)}>{manage ? tr("Terminé") : tr("Mes chaînes")}</button></div>
          {manage ? subs.map((c) => <Channel key={c.id} c={c} on />) : !latest ? <SkeletonList /> : latest.length ? latest.map((v) => <Video key={v.id} v={v} />) : <Empty icon="alert" title={tr("Impossible de charger les vidéos")} text={err} />}
        </>
      )}
    </div>
  );
}

export default function YoutubePage({ params }: { params: URLSearchParams }) {
  const v = params.get('v') ?? '';
  const c = params.get('c') ?? '';
  return /^[\w-]{11}$/.test(v) || /^UC[\w-]{22}$/.test(c) ? <Watch video={/^[\w-]{11}$/.test(v) ? v : ''} title={params.get('t') ?? ''} channel={/^UC[\w-]{22}$/.test(c) ? c : ''} /> : <Browse />;
}
